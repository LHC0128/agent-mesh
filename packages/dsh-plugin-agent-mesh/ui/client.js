"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

  // packages/dsh-plugin-agent-mesh/ui/src/host.ts
  var appCtx = null;
  var injectedSessionsSvc = null;
  var injectedWorkspacesSvc = null;
  var injectedUiWorkspaceSvc = null;
  var injectedLayoutSvc = null;
  var injectedSidebarRightSvc = null;
  var injectedBetterSidebarSvc = null;
  function setAppCtx(ctx) {
    appCtx = ctx;
  }
  __name(setAppCtx, "setAppCtx");
  function setInjectedSessionsSvc(value) {
    injectedSessionsSvc = value;
  }
  __name(setInjectedSessionsSvc, "setInjectedSessionsSvc");
  function setInjectedWorkspacesSvc(value) {
    injectedWorkspacesSvc = value;
  }
  __name(setInjectedWorkspacesSvc, "setInjectedWorkspacesSvc");
  function setInjectedUiWorkspaceSvc(value) {
    injectedUiWorkspaceSvc = value;
  }
  __name(setInjectedUiWorkspaceSvc, "setInjectedUiWorkspaceSvc");
  function setInjectedLayoutSvc(value) {
    injectedLayoutSvc = value;
  }
  __name(setInjectedLayoutSvc, "setInjectedLayoutSvc");
  function setInjectedSidebarRightSvc(value) {
    injectedSidebarRightSvc = value;
  }
  __name(setInjectedSidebarRightSvc, "setInjectedSidebarRightSvc");
  function setInjectedBetterSidebarSvc(value) {
    injectedBetterSidebarSvc = value;
  }
  __name(setInjectedBetterSidebarSvc, "setInjectedBetterSidebarSvc");
  function readCtxService(target, id) {
    if (!target) return void 0;
    try {
      return target.get?.(id);
    } catch (error) {
      console.warn(`[agent-mesh] host service lookup '${id}' failed:`, error);
      return void 0;
    }
  }
  __name(readCtxService, "readCtxService");
  function getSessionsService(ctx) {
    return readCtxService(ctx, "sessions") || ctx?.sessions || injectedSessionsSvc || readCtxService(appCtx, "sessions") || appCtx?.sessions || null;
  }
  __name(getSessionsService, "getSessionsService");
  function getWorkspacesService(ctx) {
    return readCtxService(ctx, "workspaces") || ctx?.workspaces || injectedWorkspacesSvc || readCtxService(appCtx, "workspaces") || appCtx?.workspaces || null;
  }
  __name(getWorkspacesService, "getWorkspacesService");
  function getUiWorkspaceService(ctx) {
    return readCtxService(ctx, "uiWorkspace") || ctx?.uiWorkspace || injectedUiWorkspaceSvc || readCtxService(appCtx, "uiWorkspace") || appCtx?.uiWorkspace || null;
  }
  __name(getUiWorkspaceService, "getUiWorkspaceService");
  function getLayoutService(ctx) {
    return readCtxService(ctx, "layout") || ctx?.layout || injectedLayoutSvc || readCtxService(appCtx, "layout") || appCtx?.layout || null;
  }
  __name(getLayoutService, "getLayoutService");
  function getSidebarRightService(ctx) {
    return readCtxService(ctx, "sidebarRight") || injectedSidebarRightSvc || readCtxService(appCtx, "sidebarRight") || null;
  }
  __name(getSidebarRightService, "getSidebarRightService");
  function getBetterSidebarService(ctx) {
    return readCtxService(ctx, "betterSidebar") || injectedBetterSidebarSvc || readCtxService(appCtx, "betterSidebar") || null;
  }
  __name(getBetterSidebarService, "getBetterSidebarService");

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/chat.ts
  var chat = {
    toolCall: "Tool call",
    permissionRejectedPrefix: "Approval denied: ",
    permissionCancelledPrefix: "Approval cancelled: ",
    permissionErrorPrefix: "Approval error: ",
    permissionPendingPrefix: "Awaiting approval: ",
    effortConfigFallback: "Reasoning effort",
    chipMemberTitle: "Selected Swarm member: @{member}",
    chipAgentTitle: "Selected agent: {label} (click to configure model, reasoning effort and permissions)",
    readFileFailed: "Failed to read file: {name}",
    searchFilesFailed: "Failed to search project files",
    imageUnsupported: "This agent does not declare image support (promptCapabilities.image ≠ true). Remove the images and send again.",
    attachUnsupported: 'Cannot attach "{name}": the browser has no local path for it and this agent does not declare embedded-context support. Use @ to reference a file inside the project instead.',
    diffLines: "{sign}{delta} lines",
    newFile: "new file",
    toolOutput: "output",
    terminalLabel: "terminal {id}",
    noTextContent: "(no text content)",
    copy: "Copy",
    copied: "Copied",
    code: "Code",
    wrapLines: "Wrap lines",
    unwrapLines: "No wrap",
    copyCode: "Copy code",
    thinkingOpen: "▾ Thinking…",
    thinkingClosed: "▸ Thinking…",
    thinkingCollapse: "▾ Hide reasoning",
    thinkingDone: "▸ Thought",
    permKindExecute: "Run command",
    permKindEdit: "Edit file",
    permKindDelete: "Delete file",
    permKindRead: "Read file",
    permKindSearch: "Search",
    permKindFetch: "Network request",
    permKindMove: "Move file",
    permKindFallback: "Tool approval",
    permissionRequest: "Permission request",
    collapseCommand: "Hide command",
    showFullContent: "Show full content",
    submitApproval: "Submit decision",
    phaseReady: "Session ready",
    phaseRunning: "Running",
    phaseAwaitingApproval: "Awaiting approval",
    phaseInitializing: "Initializing",
    phaseClosed: "Session closed",
    phaseError: "Session error",
    phaseMissing: "Session lost",
    phaseUnbound: "No session bound",
    phaseParked: "Waiting to resume",
    phaseTitle: "Session status: {label}",
    queuedAdapterFull: "Queued · this agent's start slots are full",
    queuedGlobalFull: "Queued · global start slots are full",
    wsInheritTitle: "Current directory",
    wsInheritDesc: "Read and write files directly in the current workspace; no new branch",
    wsIsolatedTitle: "Isolated worktree",
    wsIsolatedDesc: "Create an isolated Git branch and worktree; Diff / merge when done",
    wsIsolatedHint: "New sessions use an isolated Git worktree (this session only; Swarm members are unchanged)",
    wsInheritHint: "New sessions use the current directory (this session only; Swarm members are unchanged)",
    loadingModels: "Loading models…",
    defaultModel: "Default model",
    modelSettingsTitle: "Model and reasoning settings (this session only; Swarm members are unchanged)",
    configure: "Configure",
    modelSettingsAria: "Model and reasoning settings",
    model: "Model",
    reasoningLevel: "Reasoning level",
    runMode: "Run mode",
    selectModel: "Select model",
    toolPermissionTitle: "Tool permission: {label} (this session only; Swarm members are unchanged)",
    toolPermissionAria: "Tool permission",
    cappedBySwarm: "Limited by the current Swarm permission ceiling",
    switchAgentTitle: "Switch the conversation's agent (current: {agent})",
    endExternalTitle: "Close the external process and clean up the worktree",
    endExternalSession: "End external session",
    planProgress: "Plan {done}/{total}",
    thinking: "Thinking…",
    streamingReply: "Writing the reply…",
    wrappingUp: "Wrapping up the result…",
    executing: "Running · {text}",
    processingResult: "Processing the result…",
    generatingReply: "Generating the reply…",
    runFailed: "Run failed",
    runDone: "Done",
    elapsed: "Took {duration}",
    toolCount: "{count} tool calls",
    failedCount: "{count} failed",
    replyChars: "Reply {chars} chars",
    awaitingYourApproval: "Waiting for your approval",
    agentSegmentTitle: "Agent: {label}{meta}",
    memberSegmentTitle: "Swarm member: @{member}",
    rewindTitle: "Rewind to before this message and edit it again",
    rewindHere: "↺ Rewind here",
    backToBottom: "↓ Back to bottom",
    collapseToolResult: "Hide tool result",
    expandToolResult: "Show tool result: {summary}",
    collapseResult: "Hide result",
    collapseExecLog: "Hide execution log",
    expandExecLog: "Show the execution log with every tool call and reasoning step (does not affect the agent)",
    execLog: "Execution log",
    execLogCount: "· {count} entries",
    execLogFailedTitle: "{failed} tool calls failed; expand to see the error details",
    execLogFailed: "⚠ {failed} failed",
    srcUpdateArchivedBinding: "Update archived session binding",
    srcCleanArchived: "Clean up archived sessions",
    srcCleanDeleted: "Clean up deleted sessions",
    srcOpenLinked: "Open linked conversation",
    openLinkedNoNav: "Cannot open the linked conversation: the DSH workspace navigation service was not detected.",
    srcSaveBinding: "Save session binding",
    srcSendMessage: "Send message",
    historyNotRestored: "History has not been restored yet, so this question was not sent. Please send it again.",
    sendFailed: "Send failed",
    srcSteer: "Native steer",
    srcInterrupt: "Interrupt current turn",
    srcRewind: "Rewind conversation",
    rewindWhileRunning: "The current turn is still running; stop it before rewinding the conversation.",
    rewindNoSession: "There is no active external session to rewind.",
    srcFork: "Fork conversation",
    forkWhileRunning: "The current turn is still running; wait for it to finish before forking the conversation.",
    forkNoSession: "There is no external session to fork.",
    forkNoNewSession: "Forking failed: no new session was returned.",
    forkWindowFailed: "Fork succeeded, but creating the DSH session window failed.",
    forkTitle: "{title} (fork)",
    openRightPaneFailed: "Failed to open the right panel",
    noRightPane: "No right panel is available in the current view.",
    srcOpenSwarmPage: "Open full-screen Swarm page",
    pillTitle: "Selected agent: {label}{meta}; click to rename or configure model/reasoning effort",
    pillMeta: " ({meta})",
    mentionAllAlias: "everyone",
    fileTooLarge: '"{name}" exceeds the 8 MB limit and was not attached.',
    fileNotAttachable: '"{name}" cannot be attached: the browser has no local path for it and it is not an embeddable text file.',
    wakeAllMembers: "Wake all members",
    assignAgentHint: "Assign this agent (click the chip to adjust the model)",
    pickAgentHint: "Pick this agent (turns on Swarm automatically)",
    projectFile: "Project file",
    sendToSwarmDesc: "Send a task to the current Swarm (supports @member and model settings)",
    startSwarmDesc: "Start Swarm multi-agent collaboration mode",
    cmdForkDesc: "Fork the current conversation into an independent new session",
    cmdRewindDesc: "Rewind to the previous user message and edit it again",
    cmdStopDesc: "Stop the turn that is currently running",
    cmdNewDesc: "End the current external session and start a new conversation",
    cmdDiffDesc: "View the code changes in the current isolated worktree",
    historyRestoreFailed: "Restoring history failed; your input is kept. Please try again.",
    commandsAria: "Available commands",
    noCommands: "No commands available",
    insertCommand: "Insert {name}",
    menuMembers: "Current Swarm members (↑↓ to pick, Enter / Tab to insert)",
    menuAgentsMulti: "Local agents (↑↓ to pick, Enter / Tab to insert a chip; the same type can be @-ed more than once)",
    menuAgentsSwarm: "Local agents (↑↓ to pick; Swarm mode turns on automatically)",
    searchProjectFiles: "Search project files…",
    noMenuMatches: "No matching agents, members or project files",
    noWorkDir: "The current session has no working directory",
    menuAria: "Pick an agent or file",
    swarmComposerPlaceholder: "Type a Swarm instruction; @member or @agent to dispatch work (↑↓ and Enter to pick)…",
    swarmStartPlaceholder: "Type the Swarm objective, @ to pick agents (↑↓ and Enter to confirm), Enter to start the Swarm",
    busyNativeSteerPlaceholder: "Agent is working: Enter to steer natively, Shift+Enter for a new line",
    busyQueuePlaceholder: "Agent is working: Enter to queue, Ctrl+Enter to steer, Shift+Enter for a new line",
    composerPlaceholder: "Message {agent} (@ agent or file, / command, $ Skill)",
    attachmentOnly: "(attachment)",
    steerNow: "Steer now",
    attachTitle: "Attach an image or file",
    attachButton: "＋",
    nativeSteerTitle: "Native steer: inject into the current turn without interrupting generation",
    steerTitle: "Steer: interrupt the current turn and send right away",
    steer: "Steer",
    sending: "Sending…",
    interrupting: "Interrupting…",
    stop: "Stop",
    stopTurn: "Stop current turn",
    sendSwarmInstruction: "Send Swarm instruction",
    mergeStrategy: "Merge strategy",
    commitMessagePlaceholder: "Commit message (optional)",
    commitMessageTitle: "Merge commit message",
    precheck: "Preflight",
    merge: "Merge",
    swarmPaused: "Swarm paused",
    swarmClosed: "Swarm closed",
    swarmNeedsAttention: "The Swarm needs attention; check the board",
    membersBusy: "{count} members working",
    memberFailed: "@{member} failed; check the board",
    resultNotDelivered: 'Board result #{seq} has not reached the coordinator yet; you can send "Please summarize the board results"',
    noMemberRunning: "No member is running right now",
    srcInterruptTurn: "Interrupt turn",
    noTurnToInterrupt: "There is no running turn to interrupt (it may have just finished).",
    srcStartSwarm: "Start Swarm",
    swarmStarted: "Swarm started ({count} members). Watch the collaboration graph, message board and sub-agent activity live on the board at the right.",
    swarmToggleActiveTitle: "This session is running a Swarm; click to open the Swarm board on the right",
    swarmToggleTitle: "Turn Swarm multi-agent collaboration mode on / off",
    swarmOn: "Swarm on",
    swarmFallbackTitle: "Swarm collaboration",
    collaborationGraph: "Collaboration graph",
    boardCount: "Board ({count})",
    subAgentActivity: "Sub-agent activity",
    submittingSwarm: "Submitting the Swarm request…",
    connectingSession: 'Connecting the session; see "Active sessions" for startup progress',
    chatWith: "Chat with {agent}",
    heroHint: "Context is saved per agent. Switch agents at any time, or use Swarm to have several agents work on the same objective in parallel.",
    swarmBoardCount: "Swarm board ({count})",
    srcEnterSwarm: "Enter Swarm",
    noAgentCheckSettings: 'No usable Agent CLI detected; check the "Agents" configuration in Settings first.',
    enterSwarmTitle: "Enter Swarm multi-agent collaboration mode in one click; @ different agents and choose their model and reasoning effort",
    swarmButton: "Swarm"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/common.ts
  var common = {
    statusIdle: "Idle",
    statusRunning: "Running",
    statusError: "Error",
    statusClosed: "Closed",
    statusActive: "Active",
    statusNeedsAttention: "Needs attention",
    statusStopped: "Stopped",
    statusReady: "Ready locally",
    statusDisabled: "Disabled",
    statusMissing: "CLI not found",
    statusPaused: "Paused",
    statusSpawning: "Starting",
    statusQueued: "Queued",
    statusWorking: "Working",
    statusWaiting: "Standing by",
    statusProposed: "Proposal pending review",
    statusFailed: "Failed",
    statusKilled: "Terminated",
    modeDefault: "Default",
    modeAuto: "Auto",
    modePlan: "Plan mode",
    modeAcceptEdits: "Accept edits",
    modeDontAsk: "Don't ask",
    modeFullAccess: "Full access",
    modeReadOnly: "Read-only",
    modeArchitect: "Architect",
    modeAsk: "Ask every time",
    policyAutoAllowShort: "Full access",
    policyAutoAllowDesc: "Tools read/write files and run commands without asking",
    policyAskUser: "Manual approval",
    policyAskUserDesc: "Ask for approval before each tool runs",
    policyReadOnly: "Read-only only",
    policyReadOnlyShort: "Read-only",
    policyReadOnlyDesc: "Only reading and searching are allowed; edits are blocked",
    policyDenyAll: "Deny all",
    policyDenyAllDesc: "Reject every tool execution request",
    effortOff: "Off",
    effortMinimal: "Minimal",
    effortLow: "Low",
    effortMedium: "Medium",
    effortHigh: "High",
    effortMax: "Max",
    effortXhigh: "Extra high",
    sseDownLong: "Live connection lost; reconnecting automatically…",
    listSeparator: ", ",
    errUnreachable: "Cannot reach the local service",
    errMissingRequired: "The request is missing required fields",
    errNotFound: "The target does not exist or has been closed",
    errUnknownEndpoint: "The endpoint does not exist",
    errBadRequestBody: "The request format is invalid",
    errTooLarge: "The content exceeds the size limit",
    errUntrustedHost: "The origin is not trusted",
    failedWithHttp: "{fallback} (HTTP {status})",
    failedWithHint: "{fallback}: {text}",
    noCodeChanges: "(no code changes yet)",
    mergePreflightOk: "Preflight passed: ready to merge",
    mergeTargetBranchFallback: "the target branch",
    mergedInto: "Merged into {branch}",
    mergePreflightFailed: "Preflight failed",
    mergeFailed: "Merge failed",
    mergeConflicts: "{head}: {count} conflicted files",
    textWithReason: "{text} ({reason})",
    refresh: "Refresh",
    sourceFailed: "{source} failed",
    leadWithDetail: "{lead}: {raw}",
    sourceLiveEvents: "Live events",
    liveEventUnparsable: "Received a live event that could not be parsed",
    liveEventFailed: "Failed to process a live event",
    sourceUiUpdate: "UI update",
    uiUpdateFailed: "UI update failed",
    sourceLoadState: "Load state",
    sourceLoadSkillState: "Load Skill state",
    sourceProbe: "Probe {adapter}",
    sourceCloseSession: "Close session",
    sourceUnbind: "Unbind",
    cancel: "Cancel",
    collapse: "Collapse",
    dismiss: "Dismiss",
    usageTotals: " · total {total} tokens (in {input} / out {output})",
    contextUsageTitle: "Context {used} / {size} tokens{cost}{totalText}",
    statTurns: "{turns} turns",
    statSent: "sent {chars} chars",
    statRecv: "received {chars} chars",
    usageNotReportedTitle: "This agent does not report context usage{totalText}",
    usageNotReportedWith: "Usage not reported · {parts}",
    usageNotReported: "Usage not reported",
    sseDownShort: "Live connection lost · reconnecting",
    sseHost: "Untrusted host. Check trusted hosts locally and reload.",
    sseOrigin: "Origin mismatch. Check the reverse proxy and reload.",
    sseLogin: "Check your sign-in status and reload.",
    sseDenied: "Access denied. Check permissions and reload.",
    sseService: "Status unavailable. Check the network and service, then reload.",
    sseStream: "Live connection closed. Check proxy streaming and reload.",
    toastCount: "Occurred {count} times",
    retryTitle: 'Retry "{source}"',
    retryAria: "Retry: {source}",
    retry: "Retry",
    close: "Close",
    closeToastAria: "Close notice: {source}",
    toastRegionAria: "Notifications",
    send: "Send",
    delete: "Delete",
    expand: "Expand",
    edit: "Edit"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/host.ts
  var host = {
    nav: "Agent Mesh",
    panel: "Agent Mesh",
    newSession: "New Session"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/quota.ts
  var quota = {
    sourceRefresh: "Refresh subscription quota",
    sourceRefreshAll: "Refresh all subscription quotas",
    windowGeneric: "Window",
    weekShort: "Weekly",
    windowLabel: "{win} window",
    resetSoon: "Resets soon",
    resetInDaysHours: "Resets in {days}d {hours}h",
    resetInDays: "Resets in {days}d",
    resetInHoursMins: "Resets in {hours}h {mins}m",
    resetInHours: "Resets in {hours}h",
    resetInMins: "Resets in {mins} min",
    justNow: "Just now",
    minsAgo: "{mins} min ago",
    hoursAgo: "{hours}h ago",
    daysAgo: "{days}d ago",
    stateExhausted: "Limit reached",
    stateNotLoggedIn: "Not signed in",
    stateUnavailable: "Unavailable",
    stateQueryFailed: "Query failed",
    creditsUnlimited: "Unlimited credits",
    creditsBalance: "Credits balance {balance}",
    creditsAvailable: "Credits available",
    creditsNoneWithBalance: "No extra credits (balance {balance})",
    creditsNone: "No extra credits",
    cliNoReadOnlyQuery: "Subscription quota: the official CLI does not support read-only queries yet",
    refreshingQuota: "Refreshing subscription quota…",
    quotaNotRefreshed: "Subscription quota not refreshed; click Refresh below",
    lastRefreshed: "Last refreshed: {time}",
    refreshing: "Refreshing…",
    remainingPercent: "{percent}% left",
    noBreakdown: "No quota breakdown yet",
    quotaAndPlan: "Subscription quota & plan",
    refreshQuota: "Refresh quota",
    source: "Source: {source}",
    refreshedAt: "Refreshed at: {time} ({ago})",
    remainingUsed: "{remaining}% left ({used}% used)",
    extraCredits: "Extra credits: {credits}",
    minimaxNoQuota: "MiniMax Code CLI has no standalone read-only subscription quota command yet (ACP /usage only shows per-session usage).",
    dshNoQuota: "The DeepSeek Harness host does not expose a public subscription quota API yet.",
    agentNoQuota: "This agent is not wired to an official read-only subscription quota query yet.",
    quotaHintRefresh: 'Subscription quota not refreshed yet. Click "Refresh quota" at the top right to query it with the official read-only command (no model inference is triggered).',
    cliMissingNoQuota: "This CLI was not detected on this machine, so its subscription quota cannot be queried."
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/settings.ts
  var settings = {
    pageSubtitle: "Manage the official Agent CLIs installed on this machine, their defaults and Skill sync.",
    tabAgents: "Agents",
    tabDefaults: "Global defaults",
    tabSkills: "Skills & sync",
    boardSubtitle: "Connection profiles, default models and running sessions.",
    tabActiveSessions: "Active sessions ({count})",
    tabStartingSuffix: " · starting {count}",
    tabQueuedSuffix: " · queued {count}",
    tabSwarm: "Swarm{suffix}",
    redetect: "Detect again",
    redetectTitle: "Rescan this machine for Agent CLIs now (skips the detection cache); no Agent is started",
    sourceRedetect: "Detect agents again",
    detecting: "Detecting…",
    discoveryCacheHintBefore: 'After installing a CLI, click "Detect again" to rescan right away. You can also run ',
    discoveryCacheHintAfter: " from the Agent Mesh repository root for a zero-inference connection check (it only handshakes and opens a session; no prompt is sent).",
    discoveryCommandTitle: "Command looked up during detection",
    discoveryAria: "Agent CLI detection guide",
    discoveryNoneUsable: "No usable Agent CLI has been detected on this machine.",
    discoveryNoneFound: "The agent list has not loaded yet.",
    discoveryInstallHint: 'Install any CLI below (or the official ACP adapter named in its hint), then click "Detect again". If it is installed but not recognized, click "Configure" on its card and set the executable under "Advanced settings & launch path".',
    discoveryNoList: "The local service has not returned the supported agent list yet: it may still be starting, or loading failed (see the notice above).",
    supportedAgentsAria: "Supported agents",
    discoveryCardHint: 'After installing, click "Detect again"; if it is installed but not recognized, set the executable under "Configure → Advanced settings & launch path" on the card.',
    phaseQueued: "Queued",
    phaseStarting: "Preparing to start",
    phaseConnect: "Connecting",
    phaseInitialize: "Initialize handshake",
    phaseSessionNew: "Creating session",
    phaseSessionLoad: "Restoring session",
    purposeInteractive: "Chat",
    purposeSwarm: "Swarm",
    purposeWarm: "Prewarm",
    outcomeSucceeded: "Started",
    outcomeFailed: "Start failed",
    outcomeCancelled: "Cancelled",
    seconds: "{value}s",
    warmEconomy: "Save resources",
    warmBalanced: "Balanced",
    warmResponsive: "Responsiveness first",
    hitRate: "{percent}% ({hits}/{total})",
    noSamples: "No samples yet",
    warmSummary: "Chat prewarm · {mode} · idle processes {idle} · preparing {warming} · hit rate {rate}",
    lastStateSuffix: "(last known state)",
    warmLimitHint: 'Limit {limit}; change it under "Global defaults". The hit rate is the share of attempts in this run that successfully claimed a prewarmed process.',
    warmIdleEntry: "Idle for {idle} · kept about {remaining} longer",
    startupAria: "Startup activity",
    startupSummary: "Starting {active} · queued {queued}",
    disconnectedLastState: "(connection lost; showing the last known state)",
    adapterSlotsFull: "This agent's start slots are full ({max})",
    globalSlotsFull: "Global start slots are full ({max})",
    moreQueued: "{count} more queued",
    recentStarts: "Recent starts ({count}) · {agent} {outcome}",
    cliMissingNotice: '{notes} After installing, click "Detect again", or set the executable under "Advanced settings & launch path" below.',
    cliNotFoundOnPathDot: "This CLI was not found on the system PATH or in the standard install locations.",
    autoSaved: "Saved automatically",
    saveFailed: "Save failed",
    modelCount: "{count} models",
    supportsEffort: "Supports reasoning effort",
    modeCount: "{count} run modes",
    noAcpAdapter: "ACP adapter not installed",
    reprobe: "Probe again",
    followCliDefault: "Follow CLI default",
    cliNoModelList: "This CLI provides no model list",
    pickAfterProbe: "Available after probing",
    runModeTitle: 'Run modes each CLI declares natively; to auto-approve tool calls, configure "Permission policy" below',
    cliNoModeSwitch: "This CLI provides no mode switching",
    defaultEffort: "Default thinking / reasoning effort",
    permissionPolicy: "Permission policy",
    workspaceMode: "Workspace mode",
    advancedOpen: "▾ Advanced settings & launch path",
    advancedClosed: "▸ Advanced settings & launch path",
    discoveredCommand: "Auto-discovered CLI launch command",
    cliNotFoundOnPath: "This CLI was not found on the system PATH or in the standard install locations",
    executableOverride: "Executable override path (leave empty to auto-discover)",
    autoDiscoverPlaceholder: "Leave empty to auto-discover",
    applyPath: "Apply path",
    toggleEnabledAria: "Toggle {agent} enabled state",
    modeCountShort: "{count} modes",
    enabledClickToDisable: "Enabled (click to disable)",
    disabledClickToEnable: "Disabled (click to enable)",
    cliNotDetectedYet: "This CLI has not been detected on this machine yet",
    collapseConfig: "Hide configuration",
    rosterSummary: "{count} agents ready on this machine · click a card to adjust its default model and permissions (saved automatically)",
    refreshingQuotas: "Refreshing quotas…",
    refreshAllQuotas: "Refresh all quotas",
    collapseMissing: "▾ Hide uninstalled extension CLIs ({count})",
    showMissing: "▸ More extension CLIs ({count} not installed)",
    noRunningSessions: "No external agent sessions are running.",
    syncNative: "native {count}",
    syncRedundant: "duplicate {count}",
    syncConflict: "conflict {count}",
    syncLinked: "linked {count}",
    syncMissing: "missing {count}",
    syncDangling: "dangling {count}",
    previewing: "Previewing…",
    syncing: "Syncing…",
    previewDone: "Preview done: {count} items to sync",
    syncDone: "Sync done: {count} new links created",
    syncFailed: "Sync failed",
    unknown: "Unknown",
    skillVisibility: "Skill visibility",
    skillSourceSummary: 'Source: {dir} · {count} Skills · each CLI uses either "native read" or "symlink", never both, so nothing is injected twice',
    skillSourceHint: "Each CLI either reads ~/.agents/skills itself or relies on symlinks; scan to label each one",
    syncScope: "Sync scope",
    projectDirPlaceholder: "Project directory",
    cleanDangling: "Clean up dangling links",
    scan: "Scan",
    preview: "Preview",
    syncLinks: "Sync symlinks",
    frontmatterDiagnostics: "frontmatter compatibility diagnostics (these can make some CLIs miss a Skill entirely)",
    frontmatterIssue: "! {name}: {detail}",
    collapseDetails: "Hide details",
    expandDetailsCount: "Show details ({count} issues)",
    expandDetails: "Show details",
    alertReason: ": {reason}",
    nativeSummary: "Natively visible {native} · duplicate {redundant} · conflict {conflict}",
    linkSummary: "Linked {linked} · missing {missing} · conflict {conflict}",
    saved: "Saved",
    approvalPolicy: "Tool execution approval policy",
    approvalPolicyDesc: "Default handling when an external agent asks to edit files or run commands",
    defaultWorkspaceMode: "Default workspace mode",
    defaultWorkspaceModeDesc: "A single task can run in the current directory; isolated worktrees are recommended for parallel work",
    chatPrewarm: "Chat prewarm",
    chatPrewarmDesc: 'Opens sessions ahead of time for current-directory mode only; no prompt is sent. After saving, idle processes are recycled to the limit; sessions in use are not closed. See the hit rate under "Active sessions".',
    prewarmEconomyOption: "Save resources · no prewarm",
    prewarmBalancedOption: "Balanced · up to 2",
    prewarmResponsiveOption: "Responsiveness first · up to 4",
    defaultWorkDirDesc: "Leave empty to follow the project directory of the current session automatically",
    followProjectPlaceholder: "Follow the current project automatically",
    saveSettings: "Save changes"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/skills.ts
  var skills = {
    confidenceConfirmed: "Confirmed",
    confidenceExpected: "Expected",
    confidenceScanOnly: "Directory only",
    scopeGlobal: "Global",
    scopeProject: "Project",
    catalogNotCollected: "Not collected: this CLI's Skill list is not cached yet",
    catalogScanOnly: "This CLI does not advertise commands; only a directory scan can list them ({count} items)",
    catalogConfirmedEmpty: "Confirmed: no Skills available right now",
    groupProject: "Project Skills",
    groupProjectEmpty: "No project-level Skills in the current project directory",
    groupGlobal: "Shared global Skills",
    groupGlobalEmpty: "No shared global Skills",
    groupNative: "CLI built-ins & plugins",
    groupNativeHint: "Built-in commands and bundled extensions",
    groupNativeEmpty: "This CLI has no built-in commands or bundled extensions",
    noEntries: "No entries",
    confidenceCounts: "Confirmed {confirmed} · expected {expected} · directory only {scanOnly}",
    rescanTitle: "Rescan the Skills this agent can see in the current directory",
    noWorkDir: "(no working directory)",
    alignTitle: "Prefill an alignment message in the board input: {command}",
    align: "Align",
    boardIntro: 'Skills each agent advertises itself; "Align" only prefills a message and never sends it',
    refreshAll: "Refresh all",
    noMembers: "The Swarm has no members yet.",
    defaultWorkDir: "Default working directory",
    totalCount: "{count} in total",
    totalWithConfidence: "{count} in total (confirmed {confirmed} · expected {expected} · directory only {scanOnly})",
    filterGlobal: "Shared global",
    catalogTitle: "Skills available to each agent, by project",
    catalogIntro: "Pick a project directory and a single agent, then browse by source: project / shared global / CLI built-in (read-only, zero inference).",
    refreshCurrent: "Refresh current",
    customCwd: "Custom · {path}",
    otherPathPlaceholder: "Or enter another project path…",
    pathPlaceholder: "Enter a project directory path to see its Skills…",
    switchProject: "Switch project",
    pickProjectFirst: "Pick a project directory or enter a workspace path first.",
    noEnabledAgents: "No discovered and enabled Agent CLI right now.",
    notCollectedShort: "not collected",
    searchPlaceholder: "Search Skill name or description…",
    clear: "Clear",
    noProjectSkills: "No project-specific Skills in .agents/skills of the current project",
    noMatch: 'No Skill matches "{query}".',
    noEntriesDot: "No entries.",
    groupCount: "{label} ({count})"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/swarm.ts
  var swarm = {
    boardTitle: "Swarm Board",
    boardDescription: "View the Swarm collaboration graph, message board and live member activity",
    allActiveMembers: "all active members",
    blockedKilled: "has been terminated",
    blockedStopped: "is paused (stopped)",
    blockedProposed: "is still a proposal pending approval",
    blockedUnwakeable: "cannot be woken right now",
    blockedTargetFallback: "This target",
    routeBlockedHint: '{subject} {label}, so the message cannot be delivered. Click "Back to coordinator" to return to the coordinator session, or explicitly @ another active member.',
    reasonUnrecorded: "reason not recorded",
    routeFailedHint: "{member} failed its last turn: {reason}. Sending will try to wake this member.",
    routeFailedConfirm: "Sent to {target}; trying to wake {member} (last failure: {reason}).",
    routeBusyHint: "{member} is working on the current turn: the message is queued and will be delivered automatically when the turn ends.",
    routeBusyConfirm: "Sent to {member}; the message is queued and will be delivered automatically when the turn ends.",
    routeWakeHint: "After sending, {target} will be woken directly through the message board.",
    routeSentConfirm: "Sent to {target}.",
    loadVersionFailed: "Failed to load the earlier version",
    commitNotCaptured: "not captured",
    boardResultLabel: "@{sender} · board result #{seq}",
    signalAwaitingApproval: "Awaiting approval: {title}",
    signalAwaitingCoordinator: "Waiting for the coordinator's reply",
    senderYou: "you",
    sourceLoadSwarm: "Load Swarm",
    sourceLoadInbox: "Load attention inbox",
    roleCoordinator: "Coordinator",
    roleMember: "Member",
    roleSubAgent: "Sub-agent",
    autonomyAuto: "Auto dispatch",
    autonomySupervised: "Dispatch needs approval",
    inboxKindPermission: "Permission approval",
    inboxKindBlocker: "Blocking question",
    inboxKindProposal: "Proposal to approve",
    inboxKindDeliverable: "Deliverable to merge",
    inboxHost: "Host",
    inboxRequestedBy: "Requested by @",
    inboxCollapseDrawer: "Collapse triage drawer",
    inboxExpandDrawer: "Expand triage drawer",
    inboxNeedsYou: "Needs your decision",
    inboxTitle: "Attention inbox",
    inboxExpand: "Expand triage",
    inboxEmpty: "Nothing needs your decision: permissions, proposals, blockers and deliverables all collect here.",
    wrapperProtocol: "Collaboration protocol",
    wrapperCharter: "Shared charter",
    wrapperObjective: "Swarm objective",
    wrapperBoardDelta: "Board delta",
    wrapperBoardPointer: "Board pointer",
    wrapperProtocolSupplement: "Protocol supplement",
    wrapperRoleInstructions: "Role instructions",
    wrapperReviewContract: "Review contract",
    wrapperRolloverHandoff: "Session handoff",
    wrapperSummary: "{label}{subject}{range} · {lines} lines",
    wrapperCollapseRaw: "Hide raw system wrapper",
    wrapperExpandRaw: "Show raw system wrapper (read-only view; the original data is unchanged)",
    wrapperInjected: "System injected · {label}",
    collapseRaw: "Hide raw text",
    expandRaw: "Show raw text",
    worktreeHealth: "@{name}'s worktree is {problem}: {detail} (the main directory is never used silently instead)",
    worktreeMissing: "missing",
    worktreeInvalid: "invalid",
    worktreeNoDiagnosis: "no diagnosis provided",
    restoreToGraph: "Restore to work graph",
    interruptedSwarms: "Interrupted Swarms {count}",
    interruptedHint: "Processes are not relaunched after a restart; restoring only remounts state, members and the message board",
    interruptedPill: "Interrupted",
    interruptedMeta: "{members} members · message #{seq} · previous status {status}",
    interruptedAt: "Interrupted at {time} · {id} · {file}",
    restoreTitle: "Remount the member roster, message board and any worktrees that still exist; no ACP process is started and no model request is sent",
    restoring: "Restoring…",
    coldResumed: 'Cold-resumed: {count} old sessions were archived to sessionHistory and every non-terminated member is parked as waiting; click "Continue" or send a message to start new sessions.',
    subAgentTag: "sub",
    readOnlyVersion: "Read-only v{version}",
    versionSwitchTitle: "Switch session version: earlier versions are read-only replays and make no ACP calls",
    versionCurrentSuffix: " · current",
    versionReadOnlySuffix: " · read-only",
    effortChip: "Effort: {effort}",
    dispatchedBy: "Dispatched by @{member}",
    worktreeChip: "Worktree {branch}",
    readOnlyReplay: "Read-only replay v{version} · commit {commit}",
    replayReason: " · reason: {reason}",
    loadingHistory: "Loading conversation history…",
    historyLoadFailed: "Cannot load history: {error}",
    versionNoTranscript: "This version has no saved conversation.",
    noLiveOutput: "No live output yet. Tool calls and replies stream here once the member starts working.",
    noActiveSession: "This member has no active session yet.",
    directInstructPlaceholder: "@{name} directly with more instructions…",
    skipKilled: "Terminated",
    skipEdgePaused: "Link tripped",
    skipRateLimited: "Rate limited",
    skipEpochBudget: "Budget exhausted",
    skipPairHardCap: "Round-trip limit reached",
    skipTextOnlyPause: "Mutual @ tripped",
    skipReviewRoundCap: "Review round limit reached",
    skipJoinBarrier: "Gathering at barrier",
    skipProposed: "Pending approval, not started",
    filterAll: "All",
    filterAttention: "Needs attention",
    searchPostsPlaceholder: "Search messages…",
    replayLive: "Live",
    replayPosition: "Replay #{seq} / #{max}",
    replayAria: "Message board timeline replay",
    backToLive: "Back to live",
    noMatchingPosts: "No matching messages.",
    urgent: "Urgent",
    reviewUndelivered: "Review submission not delivered",
    undelivered: "Not delivered",
    deferred: "Deferred",
    boardComposerPlaceholder: "Post to the board (supports @member)…",
    postBrief: "Brief",
    postDirective: "Directive",
    postHandoff: "Handoff",
    postQuestion: "Question",
    postBlocker: "Blocker",
    postReviewRequest: "Review request",
    postResult: "Result",
    postAck: "Ack",
    postStatusUpdate: "Progress",
    filterByMemberTitle: "Click to filter messages related to {label}",
    startSwarm: "Start Swarm",
    noAgentForSwarm: 'No usable Agent CLI detected yet: install one and click "Detect again", or set the CLI path under "Agents".',
    coordinatorPickerTitle: "The session or new agent that coordinates this Swarm",
    currentSessionSuffix: " · current session",
    newAgentOption: "New · {agent}",
    autonomy: "Autonomy",
    autonomyTitle: "Decide whether dispatched members start right away or first become grey proposals for you to review",
    autonomyAutoOption: "{label} (start right away)",
    autonomySupervisedOption: "{label} (review proposals first)",
    allowedAgents: "Allowed agents",
    objective: "Objective",
    objectivePlaceholder: "What should this Swarm accomplish?",
    startSwarmTitle: "By default members may read/write files and run commands inside their own workspaces",
    starting: "Starting…",
    collapseInlineEdit: "Collapse inline editing",
    clickToInlineEdit: "Click the grey card to edit inline",
    noTaskBrief: "(no task description)",
    collapseInlineEditArrow: "▲ Collapse inline editing",
    expandInlineEditArrow: "▾ Click to edit inline (adapter / model / reasoning level / permission / workspace / task brief)",
    approveStart: "Approve & start",
    park: "Park",
    editInPlace: "Edit in place",
    deleteProposalTitle: "Delete only this grey proposal card; other proposals in the batch are unaffected",
    adapter: "Adapter",
    followDefaultModel: "Follow default model",
    followDefaultModelPlaceholder: "Leave empty to follow the default model",
    reasoningTier: "Reasoning level",
    followDefault: "Follow default",
    effortPlaceholder: "e.g. high (leave empty to follow the default)",
    permission: "Permission",
    workspace: "Workspace",
    taskBrief: "Task brief",
    taskBriefPlaceholder: "The concrete task this member owns and its definition of done…",
    proposalSaveHint: "Changes persist as soon as you save; approving creates the session and worktree from this configuration.",
    saveDraftTitle: "Save draft changes",
    saving: "Saving…",
    saveChanges: "Save changes",
    memberTotal: "{count} members in total (including dispatched sub-agents)",
    collapseForm: "Hide form",
    dispatchNewMember: "＋ Dispatch new member",
    proposedParkedSummary: "{proposed} proposals pending · {parked} parked",
    approveAndStart: "Approve and start",
    createParkedOnly: "Create parked only",
    rejectWithFeedback: "Reject with feedback",
    approvedParked: "Approved · parked (no session)",
    start: "Start",
    reject: "Reject",
    memberNameOptional: "Member name (optional)",
    memberNamePlaceholder: "e.g. frontend / reviewer",
    leaveEmptyDefault: "Leave empty for default",
    reasoningEffort: "Reasoning effort",
    cliNotProvided: "Not provided by this CLI",
    parentNode: "Parent node",
    parentNodeTitle: "The new member hangs under this node (only depth < 2 can dispatch further children)",
    coordinatorOption: "@coordinator · Coordinator",
    taskDescription: "Task description",
    taskDescriptionPlaceholder: "Describe the concrete task this member owns and its definition of done…",
    dispatchNowHint: "Create the session and start work immediately",
    dispatchSupervisedHint: "Under supervised autonomy this only creates a grey proposal card; no session or worktree is created",
    dispatchMember: "Dispatch member",
    dispatching: "Dispatching…",
    dispatchNow: "Dispatch now",
    submitDraft: "Submit draft",
    worktreeDiffTitle: "@{member} worktree diff",
    slotConfigAria: "Configure Swarm agent settings",
    followGlobalModelWith: "Follow global model ({label})",
    followGlobalModel: "Follow global model",
    probing: "Probing…",
    modelIdPlaceholder: "Model ID (leave empty for default)",
    memberNameLabel: "Member name (synced to the chip and the collaboration graph)",
    memberNameInputPlaceholder: "e.g. {example} (leave empty to auto-name; press Enter to finish)",
    slotPermissionTitle: "Inherits this Swarm's permission ceiling by default",
    fullAccessReadWrite: "Full access (read/write)",
    readOnlyReview: "Read-only (for review/research)",
    followGlobalWith: "Follow global ({label})",
    isolatedRecommended: "Isolated worktree (recommended)",
    sharedCurrentDir: "Share the current directory",
    reasoningThinkingEffort: "Reasoning / thinking effort",
    effortFollowAdapterTitle: "Follow the adapter's global default (Settings → this agent → default reasoning effort)",
    followGlobal: "Follow global",
    slotScopeHint: "Applies to this Swarm member only; the current session's own model / permission / workspace are set by the pickers in the input box below, and neither overrides the other.",
    removeMember: "Remove member",
    slotChipTitle: "Click to adjust this agent's model, reasoning effort and workspace",
    remove: "Remove",
    addAgentTitle: "Add a specific agent and configure its model and reasoning effort (type @ or use ↑↓ and Enter to pick)",
    addAgentButton: "＋ @Agent",
    autonomySupervisedToggleTitle: 'Now: before dispatching a new agent, the coordinator puts a grey card on the work graph for your approval; click to switch to "Auto dispatch"',
    autonomyAutoToggleTitle: 'Now: the coordinator creates a worktree and starts a new agent directly when dispatching; click to switch to "Dispatch needs approval"',
    swarmChipMeta: "{count} members · {used}/{limit}",
    rightWorkGraph: "Work graph on the right",
    actorUser: "User",
    objectiveConflict: "Version conflict; the objective was not overwritten. Check the latest content and try again.",
    objectiveUpdateFailed: "Could not update the Swarm objective",
    sameAsCurrent: "Same as current",
    reasonLabel: "Reason: {reason}",
    versionChangedPickAgain: "The version has changed; pick again",
    restoreCreatesVersion: "Restoring creates a new version",
    confirmRestore: "Confirm restore",
    restoreThisVersion: "Restore this version",
    restoreOriginalRequest: "Restore the original request",
    objectiveEditedMeanwhile: "The objective was updated while you were editing; your draft is kept. Check the latest content above first.",
    objectiveCounter: "Swarm objective · {length}/300",
    changeReasonRequired: "Reason for change (required)",
    lockObjectiveHint: "Lock the objective; the coordinator can still update the focus",
    reviewedContinueEditing: "Reviewed the new version, keep editing",
    saveObjective: "Save objective",
    objectiveHeader: "Swarm objective · Goal",
    objectiveLocked: "Locked",
    objectiveAutoMaintained: "Auto-maintained",
    originalRequest: "Original request",
    noObjective: "No objective set",
    lastFocus: "Last focus",
    currentFocus: "Current focus",
    deliverySummary: "Delivery summary",
    objectiveUnchanged: "Objective not updated",
    waitingCoordinatorUpdate: "Waiting for the coordinator to update",
    collapseHistory: "Hide history",
    history: "History",
    unlock: "Unlock",
    lock: "Lock",
    savingEllipsis: "Saving…",
    noObjectiveChanges: "No objective changes yet",
    originalRequestByUser: "Original request · User",
    archiveClosed: "Ended",
    archiveSleeping: "Sleeping",
    historyLoadFailedShort: "Failed to load history",
    loadingHistoryShort: "Loading history…",
    swarmHistory: "Swarm history",
    backToWorkbench: "Back to workbench",
    searchHistoryPlaceholder: "Search title or objective",
    searchHistoryAria: "Search Swarm history",
    search: "Search",
    allProjects: "All projects",
    currentProject: "Current project",
    prevPage: "Previous",
    pageInfo: "Page {page} · {total} total",
    nextPage: "Next",
    noMatchingHistory: "No matching Swarm history",
    archiveRowMeta: "{status} · {members} members · message #{seq} · {time}",
    filterProject: "Filter project: {project}",
    viewRecord: "View record",
    backToHistoryList: "Back to history list",
    archiveReadOnly: "Read-only · viewing does not start any agent",
    archiveRestoreTitle: "Only restores the work graph; sessions start when you continue a member or send a message",
    archiveTabsAria: "Archived board or member conversations",
    archiveBoardTab: "Archived board · {count} members",
    archiveMemberTab: "@{name} · {adapter} conversation",
    conversationVersionsAria: "Conversation versions",
    goalLine: "Goal: {goal}",
    currentFocusLine: "Current focus: {focus}",
    resultLine: "Result: {result}",
    memberProgress: "Member progress ({count})",
    noProgressSummary: "No progress summary yet",
    olderPosts: "Older messages",
    newerPosts: "Newer messages",
    noPosts: "No messages yet",
    archiveIncomplete: "The archive is incomplete; only saved conversations are shown.",
    olderConversation: "Earlier conversation",
    newerConversation: "Later conversation",
    versionNoSavedConversation: "This version has no saved conversation yet",
    worktreeHealthShort: "Worktree {problem}: {detail} (the main directory is never used silently instead)",
    proposalLine: "Proposal: {brief}",
    pendingReview: "pending review",
    gatePassedClean: "Gate passed (no unmerged changes in the worktree)",
    gateFailed: "Gate failed: {command}",
    gateVerifyFailed: "verify command failed",
    gateBadgeTitle: "WorktreeGate passed · {kind} · {ms}ms{pending}",
    gatePendingFiles: " · {count} files to merge",
    gateKindReview: "Review",
    gateKindResult: "Result",
    signalDoing: "Doing: {doing}",
    signalPlan: "Plan: {plan}",
    signalWaitingFor: "Waiting for @{member}",
    signalError: "Error: {error}",
    pausedLine: 'Paused: wake-ups are blocked; click "Continue" to resume delivering undelivered messages from the suspended cursor',
    gatePassedBadge: "Gate passed",
    worktreeStatusTitle: "Worktree status: {branch} · {path}",
    versionSwitchTitleShort: "Switch session version (earlier versions are read-only replays)",
    resumeTitle: "Return to standby and resume delivering undelivered messages from the suspended cursor",
    pauseTitle: "Cancel this member's running ACP turn and pause it; it is not woken while paused",
    continue: "Continue",
    pause: "Pause",
    addChildTitle: "Add a child node under @{member} (depth {depth})",
    addChild: "+ Child node",
    liveActivity: "Live activity",
    board: "Board",
    worktreeBrokenContinueTitle: "The worktree is broken; continuing will be refused with a diagnosis",
    continueTitle: "Create a new ACP session for this member and pick up from its message board cursor",
    diffMergeTitle: "View the worktree diff and run a conservative merge preflight (dry-run; nothing is merged)",
    diffMerge: "Diff & merge",
    rolloverTitle: "Start a fresh-context session (worktree and changes are kept; the old session stays archived for replay)",
    rolloverSession: "Switch to new session",
    newSession: "New session",
    stopMemberTitle: "Stop this member and the sub-agents it dispatched (worktrees are kept)",
    joinWaitingTitle: "Fork-Join gathering: waiting for {members}",
    joinWaitingNone: "none",
    proposedCount: "Proposals pending {count}{parked}",
    parkedSuffix: " · parked {count}",
    addChildHeader: "New child node · parent @{parent}",
    autoNamePlaceholder: "Leave empty to auto-name",
    permissionWorkspace: "Permission / workspace",
    readWrite: "Read/write",
    childBriefPlaceholder: "Write a clear one-line division of work for @{parent}'s child node…",
    creating: "Creating…",
    createChild: "Create child node",
    replayViewAt: "Replay view: as of #{seq}",
    diffAndMergeTitle: "@{member} worktree diff & safe merge",
    confirmMergeBack: "Confirm merge back into the main branch",
    mergeBackQuestion: "Merge @{member} back into the main branch?",
    mergeWorktree: "Merge worktree",
    merging: "Merging…",
    runMerge: "Merge",
    charterHeader: "Shared charter · Charter",
    workingWaiting: "Working {working} · standing by {waiting}",
    activeMembers: "Active members {active}/{total}",
    messageSeq: "Message #{seq}",
    joinChip: "Join {id} · {remaining} left",
    pausedEdges: "Tripped links {count}",
    attentionChip: "Needs attention: {reason}",
    autonomyChipTitle: "Autonomy: decides whether swarm_spawn starts work right away or first becomes a proposal for review",
    autonomyChip: "Autonomy: {label}",
    startingEllipsis: "Starting…",
    rejectFeedbackPlaceholder: "Revision notes for the rejection (optional; sent back to the requester for replanning)",
    graphHint: "Click a node card to focus its conversation or edit a proposal; pause, + child node and gated merge all work directly on the graph",
    proposalEditHeader: "Edit proposal · @{name} (click another grey card on the graph to switch)",
    approvedParkedCount: "Approved and parked ({count})",
    topoWorktreeHealth: "Worktree {problem}: {detail}",
    topoCheckDirectory: "check the directory",
    edgeTitle: "{from} {arrow} {to} · {hops} round trips{latest}{paused}",
    edgeLatestSuffix: " · latest exchange",
    edgePausedSuffix: " · paused: {reason}",
    edgeUnknownReason: "unknown reason",
    stepReadDiff: "Load diff",
    stepSafetyCheck: "Safety check",
    precheckNotRun: "Merge preflight not run",
    precheckFailed: "Merge preflight failed",
    stepApprovePermission: "Approve permission",
    stepApproveProposal: "Approve proposal",
    stepRejectProposal: "Reject proposal",
    stepMergePrecheck: "Merge preflight",
    noActiveSwarm: 'No Swarm is in progress. Click "Swarm" in the chat box on the left, or type /swarm followed by the objective, to start one.',
    runningSessions: "Running agent sessions ({count})",
    backgroundSession: "Independent background session",
    jumpToLinkedTitle: "Click to jump to the linked conversation",
    notLinkedTitle: "Not linked to an active conversation window; you can close it directly",
    open: "Open",
    stepSwitchAutonomy: "Switch autonomy",
    stepDeleteDraft: "Delete draft",
    stepStartMember: "Start member",
    stepPauseMember: "Pause member",
    stepResumeMember: "Resume member",
    stepPostMessage: "Post message",
    openFullscreenTitle: "Open the same interactive work graph in the full-screen two-column workbench (selection stays in sync)",
    noFullscreenPage: "No full-screen Swarm page is available in the current view.",
    enlarge: "Enlarge",
    autonomyToggleTitle: "Dispatch needs approval: a grey card waits for your approval first; Auto dispatch: create the worktree and start right away",
    wakeBudgetTitle: "Wake budget {used}/{limit}",
    topUpBudget: "Top up budget",
    hibernateTitle: "Keep the board and worktrees and release running resources; restore it from Swarm history",
    hibernateSwarm: "Hibernate Swarm",
    hibernating: "Hibernating…",
    hibernate: "Hibernate",
    closeSwarmTitle: "End the Swarm; its history becomes read-only and cannot continue. Hibernate instead if you want to continue later.",
    closeSwarm: "Close Swarm",
    restoreDefaultsTitle: "Closing the Swarm restores the original default model/reasoning effort automatically",
    restoreOnClose: "Closing will automatically restore {count} persisted CLI preferences",
    collapseStartForm: "Hide start form",
    workbenchHint: "Full screen and the right dock share the same interactive work graph: pause/continue, + child node and Diff & merge work right on the cards.",
    topoWorking: "Working",
    topoStandby: "Standing by",
    topoWaiting: "Waiting",
    topoStarting: "Starting",
    proposalClickToEdit: "Proposal pending review (click to edit)",
    pausedWakeBlocked: "Paused · wake-ups blocked",
    waitingForMember: "Waiting for @{member}",
    coordinatorRole: "Plans, splits, dispatches and merges the work",
    ready: "Ready",
    topologyAria: "Member signal-flow topology",
    dispatchedLink: "{from} dispatched {to}",
    dispatchedStandby: "{parent} dispatched {count} standby members",
    approve: "Approve",
    deleteShort: "Del",
    resumeShortTitle: "Return to standby and resume the suspended messages",
    pauseShortTitle: "Pause this member and cancel its current turn",
    addChildShortTitle: "Add a child node under @{member}",
    diffMergeShortTitle: "View the diff and run a safe merge preflight",
    memberDiffTitle: "View this member's worktree diff",
    stopMemberShortTitle: "Stop this member and its sub-agents (worktrees are kept)",
    turnsSuffix: " · {turns} turns",
    scopeLine: "\nScope: {scope}",
    branchLine: "\nBranch: {branch}",
    versionsTitle: "{count} session versions; click to view history",
    turnsSuggestRollover: "{turns} turns · new session suggested",
    foldedTitle: "Folded {count} standby members that have not posted yet: {names}",
    foldedLabel: "Standing by · {count} members without posts",
    expandCount: "Expand ({count})",
    foldMembers: "Fold {count} standby members without posts",
    focusModel: "Model {model}",
    focusEffort: "Effort {effort}",
    focusWsInherit: "Workspace: current directory",
    focusWsIsolated: "Workspace: isolated worktree",
    stepSwitchModel: "Switch model",
    stepSwitchEffort: "Switch reasoning effort",
    stepSwitchMode: "Switch run mode",
    stepSwitchPolicy: "Switch permission policy",
    stepReadMemberDiff: "Load member diff",
    stepInterruptMember: "Interrupt member turn",
    interruptFailed: "Interrupt failed",
    noSwarmToSend: "No Swarm in progress; cannot send.",
    stepSendSwarmMessage: "Send Swarm message",
    sendSwarmMessageFailed: "Failed to send the Swarm message",
    noMemberSessionTrace: "This member has no active session yet, so there is no session trace.",
    memberNoSavedOutput: "@{member}'s session has no saved output yet; tool calls and replies show up here live once it starts working.",
    loadingMemberTrace: "Loading @{member}'s session trace…",
    awaitingApprovalCount: "Waiting for your approval ({count})",
    memberDiffReadTitle: "Load this member's worktree diff (read-only; no agent call is made)",
    loadingEllipsis: "Loading…",
    backToCoordinatorTitle: "Return to the coordinator's main session",
    backToCoordinator: "Back to coordinator",
    focusRouteTitle: "Messages are delivered to this member through the message board; type @another member or @all to change the target",
    backToCoordinatorSendTitle: "Return to the coordinator session to keep sending",
    focusPlaceholder: "Message @{member} (Enter to send, Shift+Enter for a new line; @another member reroutes)",
    focusInputAria: "Message the focused member @{member}",
    noSessionNoModel: "This member has no active session, so its model cannot be changed",
    adjustMemberModel: "Adjust @{member}'s model and reasoning settings",
    readOnlyCeiling: "Limited by this Swarm's read-only ceiling; write access cannot be granted",
    noSessionNoPolicy: "This member has no active session, so its permission cannot be changed",
    adjustMemberPolicy: "Adjust @{member}'s tool permission",
    stopMemberTurn: "Stop @{member}'s current turn",
    sendEnter: "Send (Enter)",
    usageUnknown: "Usage unknown",
    usageNotReported: "Not reported",
    usageWithTurns: "{total} ({turns}/{attempts} turns)",
    averageMs: "{ms} ms ({n} samples)",
    timingHeader: "Time per stage · average",
    timingSession: "Session acquisition: {value}",
    timingDispatch: "Dispatch to send: {value}",
    timingFirstEvent: "Send to first event: {value}",
    timingTool: "Tool busy time: {value}",
    timingNote: "The first event includes reasoning, text or tool activity. Tools count only turns that made calls, and overlapping time within a turn counts once. The stages cannot be added together.",
    runSince: "This run started at {started}; counts reset after a cold resume.",
    statAttempts: "Turns run",
    statPromptChars: "Prompt chars",
    statPeak: "Peak per turn",
    turnOutcomes: "Turns returned {completed} · in flight {inFlight} · cancelled {cancelled} · failed {failed}",
    toolFailures: "{count} tool calls failed. A returned turn does not mean the task succeeded; check the execution log.",
    memberCost: "Member cost",
    sortedByPromptChars: "Sorted by prompt chars, descending",
    colTurns: "Turns",
    tokensReported: "Reported {total} tokens · input {input} / output {output}",
    noTokenStats: "No token statistics available.",
    tokensNotReported: "Tokens not reported; prompt chars do not represent usage.",
    zeroUsageTurns: "{count} turns returned all-zero usage and were excluded; that does not mean they were free.",
    boardMessages: "Board messages",
    foldedPercent: "Folded {percent}%",
    noMessages: "No messages yet",
    postsDelivered: "Delivered {posts} · folded {folded} ({chars} chars)",
    noTurnsYet: "No turns have run in this session yet.",
    taskReviews: "Task reviews",
    boardHistory: "Board history",
    boardHistoryIncomplete: "The board history is incomplete; only readable records are counted below.",
    passedAssigned: "Passed / assigned",
    pendingCount: "Pending",
    returnedCount: "Times sent back",
    reviewSummary: "Submitted for review {submitted} times · passed first time {firstPass} · passed after rework {afterRework}",
    noFormalReviews: "No formal review tasks yet.",
    undeliveredHandoffs: "{count} handoffs were not delivered",
    metricsLoadFailed: "Cannot load collaboration efficiency",
    efficiency: "Collaboration efficiency",
    lastUpdated: "Last updated {time}",
    loadingStats: "Loading statistics…",
    stillShowingLast: "; still showing the last result.",
    workGraph: "Work graph",
    boardTab: "Board ({count})",
    swarmBarMeta: "{count} members{subAgents} · budget {used}/{limit}",
    subAgentsSuffix: " (incl. {count} sub-agents)",
    purposeSwarmLabel: "Swarm"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/en/index.ts
  var en = {
    chat,
    common,
    host,
    quota,
    settings,
    skills,
    swarm
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/chat.ts
  var chat2 = {
    toolCall: "工具调用",
    permissionRejectedPrefix: "已拒绝授权：",
    permissionCancelledPrefix: "已取消授权：",
    permissionErrorPrefix: "授权异常：",
    permissionPendingPrefix: "等待授权：",
    effortConfigFallback: "思考强度",
    chipMemberTitle: "已选协同成员：@{member}",
    chipAgentTitle: "已选智能体：{label}（点击配置模型、推理强度与权限）",
    readFileFailed: "读取文件失败：{name}",
    searchFilesFailed: "搜索项目文件失败",
    imageUnsupported: "该 Agent 未声明支持图片（promptCapabilities.image ≠ true），请移除图片后再发送。",
    attachUnsupported: "无法附加「{name}」：浏览器端没有本机路径，且该 Agent 未声明支持内嵌上下文。请改用 @ 引用项目内文件。",
    diffLines: "{sign}{delta} 行",
    newFile: "新文件",
    toolOutput: "输出",
    terminalLabel: "终端 {id}",
    noTextContent: "(无文本内容)",
    copy: "复制",
    copied: "已复制",
    code: "代码",
    wrapLines: "自动换行",
    unwrapLines: "取消换行",
    copyCode: "复制代码",
    thinkingOpen: "▾ 正在思考…",
    thinkingClosed: "▸ 正在思考…",
    thinkingCollapse: "▾ 收起思考过程",
    thinkingDone: "▸ 已思考",
    permKindExecute: "执行命令",
    permKindEdit: "修改文件",
    permKindDelete: "删除文件",
    permKindRead: "读取文件",
    permKindSearch: "搜索",
    permKindFetch: "网络请求",
    permKindMove: "移动文件",
    permKindFallback: "工具授权",
    permissionRequest: "权限请求",
    collapseCommand: "收起命令",
    showFullContent: "查看完整内容",
    submitApproval: "提交审批",
    phaseReady: "会话就绪",
    phaseRunning: "执行中",
    phaseAwaitingApproval: "等待审批",
    phaseInitializing: "初始化中",
    phaseClosed: "会话已关闭",
    phaseError: "会话异常",
    phaseMissing: "会话失联",
    phaseUnbound: "未绑定会话",
    phaseParked: "等待恢复",
    phaseTitle: "会话状态：{label}",
    queuedAdapterFull: "排队 · 同类启动已满",
    queuedGlobalFull: "排队 · 全局启动已满",
    wsInheritTitle: "当前目录",
    wsInheritDesc: "直接在当前工作区读写文件，不新建分支",
    wsIsolatedTitle: "独立工作树",
    wsIsolatedDesc: "创建隔离 Git 分支与工作树，完成后可 Diff / 合并",
    wsIsolatedHint: "新会话使用独立 Git 工作树（仅作用于当前会话，不改变 Swarm 成员）",
    wsInheritHint: "新会话直接使用当前目录（仅作用于当前会话，不改变 Swarm 成员）",
    loadingModels: "读取模型中…",
    defaultModel: "默认模型",
    modelSettingsTitle: "模型与推理设置（仅作用于当前会话，不改变 Swarm 成员）",
    configure: "配置",
    modelSettingsAria: "模型与推理设置",
    model: "模型",
    reasoningLevel: "推理等级",
    runMode: "运行模式",
    selectModel: "选择模型",
    toolPermissionTitle: "工具执行权限：{label}（仅作用于当前会话，不改变 Swarm 成员）",
    toolPermissionAria: "工具执行权限",
    cappedBySwarm: "受当前协同权限上限限制",
    switchAgentTitle: "切换对话的 Agent（当前：{agent}）",
    endExternalTitle: "关闭外部进程并清理工作树",
    endExternalSession: "结束外部会话",
    planProgress: "计划 {done}/{total}",
    thinking: "正在思考…",
    streamingReply: "正在输出回复…",
    wrappingUp: "正在整理结果…",
    executing: "正在执行 · {text}",
    processingResult: "正在处理结果…",
    generatingReply: "正在生成回复…",
    runFailed: "执行失败",
    runDone: "完成",
    elapsed: "用时 {duration}",
    toolCount: "工具 {count} 次",
    failedCount: "{count} 项失败",
    replyChars: "回复 {chars} 字",
    awaitingYourApproval: "等待你的授权",
    agentSegmentTitle: "智能体：{label}{meta}",
    memberSegmentTitle: "协同成员：@{member}",
    rewindTitle: "回退到此消息前并重新编辑",
    rewindHere: "↺ 回退到此",
    backToBottom: "↓ 回到底部",
    collapseToolResult: "收起工具返回结果",
    expandToolResult: "展开工具返回结果：{summary}",
    collapseResult: "收起结果",
    collapseExecLog: "收起执行日志",
    expandExecLog: "展开执行日志，查看完整工具调用与思考记录（不影响 Agent 执行）",
    execLog: "执行日志",
    execLogCount: "· {count} 条",
    execLogFailedTitle: "{failed} 条工具调用失败，展开可查看错误详情",
    execLogFailed: "⚠ {failed} 项失败",
    srcUpdateArchivedBinding: "更新已归档会话绑定",
    srcCleanArchived: "清理已归档会话",
    srcCleanDeleted: "清理已删除会话",
    srcOpenLinked: "打开关联对话",
    openLinkedNoNav: "无法打开关联对话：未检测到 DSH 工作区导航服务。",
    srcSaveBinding: "保存会话绑定",
    srcSendMessage: "发送消息",
    historyNotRestored: "历史消息尚未恢复，未发送本次提问。请重新发送。",
    sendFailed: "发送失败",
    srcSteer: "原生插话",
    srcInterrupt: "中断当前回合",
    srcRewind: "回退对话",
    rewindWhileRunning: "当前回合仍在运行，请先停止后再回退对话。",
    rewindNoSession: "当前没有活跃的外部会话，无法回退。",
    srcFork: "分叉对话",
    forkWhileRunning: "当前回合仍在运行，请等待结束后再分叉对话。",
    forkNoSession: "当前没有可分叉的外部会话。",
    forkNoNewSession: "分叉会话失败：未返回新会话。",
    forkWindowFailed: "分叉成功，但创建 DSH 会话窗口失败。",
    forkTitle: "{title} (分支)",
    openRightPaneFailed: "打开右侧面板失败",
    noRightPane: "当前界面没有可用的右侧面板。",
    srcOpenSwarmPage: "打开全屏协同页",
    pillTitle: "已选智能体：{label}{meta}，点击重命名或配置模型/推理强度",
    pillMeta: "（{meta}）",
    mentionAllAlias: "全体",
    fileTooLarge: "「{name}」超过 8 MB 上限，未附加。",
    fileNotAttachable: "「{name}」无法附加：浏览器端没有本机路径，且不是可内嵌的文本文件。",
    wakeAllMembers: "唤醒全部成员",
    assignAgentHint: "指派此 Agent（可点击胶囊调模型）",
    pickAgentHint: "选择此 Agent（自动开启协同）",
    projectFile: "项目文件",
    sendToSwarmDesc: "向当前协同发送任务（支持 @ 成员与模型配置）",
    startSwarmDesc: "启动 Swarm 多 Agent 协同模式",
    cmdForkDesc: "从当前对话分叉出独立新会话",
    cmdRewindDesc: "回退到上一条用户消息并重新编辑",
    cmdStopDesc: "停止当前正在运行的回合",
    cmdNewDesc: "结束当前外部会话并开始新对话",
    cmdDiffDesc: "查看当前隔离工作树的代码变更",
    historyRestoreFailed: "历史消息恢复失败，已保留输入，请重试。",
    commandsAria: "可用命令",
    noCommands: "没有可用命令",
    insertCommand: "插入 {name}",
    menuMembers: "当前协同成员（↑↓ 选择，Enter / Tab 插入）",
    menuAgentsMulti: "本机智能体（↑↓ 选择，Enter / Tab 插入胶囊，可多次 @ 同类型）",
    menuAgentsSwarm: "本机智能体（↑↓ 选择，自动进入协同模式）",
    searchProjectFiles: "搜索项目文件…",
    noMenuMatches: "没有匹配的智能体、成员或项目文件",
    noWorkDir: "当前会话没有工作目录",
    menuAria: "选择智能体或文件",
    swarmComposerPlaceholder: "输入协同指令，@成员 或 @智能体 派发任务（↑↓ 回车选择）…",
    swarmStartPlaceholder: "输入协同目标，@ 选择智能体（↑↓ 回车确认），Enter 启动 Swarm",
    busyNativeSteerPlaceholder: "Agent 处理中：Enter 原生插话，Shift+Enter 换行",
    busyQueuePlaceholder: "Agent 处理中：Enter 入队，Ctrl+Enter 插话，Shift+Enter 换行",
    composerPlaceholder: "向 {agent} 发送消息（@ 智能体或文件，/ 命令，$ Skill）",
    attachmentOnly: "(附件)",
    steerNow: "插队",
    attachTitle: "附加图片或文件",
    attachButton: "＋",
    nativeSteerTitle: "原生插话：直接注入当前回合，不中断生成",
    steerTitle: "插话：中断当前回合并立即发送",
    steer: "插话",
    sending: "正在发送…",
    interrupting: "正在中断…",
    stop: "停止",
    stopTurn: "停止当前回合",
    sendSwarmInstruction: "发送协同指令",
    mergeStrategy: "合并策略",
    commitMessagePlaceholder: "提交信息（可选）",
    commitMessageTitle: "合并提交信息",
    precheck: "预检",
    merge: "合并",
    swarmPaused: "协同已暂停",
    swarmClosed: "协同已关闭",
    swarmNeedsAttention: "协同需要处理，请查看看板",
    membersBusy: "{count} 名成员处理中",
    memberFailed: "@{member} 执行失败，请查看看板",
    resultNotDelivered: "看板结果 #{seq} 尚未送达协调者，可发送“请汇总看板结果”",
    noMemberRunning: "当前无成员在执行",
    srcInterruptTurn: "中断回合",
    noTurnToInterrupt: "没有正在运行的回合可中断（可能刚结束）。",
    srcStartSwarm: "启动 Swarm",
    swarmStarted: "已启动 Swarm 协同（{count} 成员），可在右侧看板实时查看协作图、留言板与子 Agent 过程。",
    swarmToggleActiveTitle: "当前会话正在进行 Swarm 协同，点击打开右侧协同看板",
    swarmToggleTitle: "开启 / 关闭 Swarm 多 Agent 协同模式",
    swarmOn: "协同中",
    swarmFallbackTitle: "Swarm 协同",
    collaborationGraph: "协作图",
    boardCount: "看板 ({count})",
    subAgentActivity: "子 Agent 过程",
    submittingSwarm: "正在提交协同请求…",
    connectingSession: "正在连接会话，启动进度见「活跃会话」",
    chatWith: "与 {agent} 对话",
    heroHint: "上下文独立保存，可随时切换 Agent，或用「协同」让多个 Agent 并行处理同一目标。",
    swarmBoardCount: "协同看板 ({count})",
    srcEnterSwarm: "进入协同",
    noAgentCheckSettings: "未检测到可用的 Agent CLI，请先在设置中检查「智能体」配置。",
    enterSwarmTitle: "一键进入 Swarm 多 Agent 协同模式，可 @ 不同 Agent 并指定模型与推理强度",
    swarmButton: "协同"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/common.ts
  var common2 = {
    statusIdle: "空闲",
    statusRunning: "运行中",
    statusError: "出错",
    statusClosed: "已关闭",
    statusActive: "进行中",
    statusNeedsAttention: "需要关注",
    statusStopped: "已停止",
    statusReady: "本机就绪",
    statusDisabled: "已停用",
    statusMissing: "未检测到 CLI",
    statusPaused: "已暂停",
    statusSpawning: "启动中",
    statusQueued: "排队中",
    statusWorking: "工作中",
    statusWaiting: "待命",
    statusProposed: "提案待审",
    statusFailed: "失败",
    statusKilled: "已终止",
    modeDefault: "默认",
    modeAuto: "自动",
    modePlan: "计划模式",
    modeAcceptEdits: "接受编辑",
    modeDontAsk: "不询问",
    modeFullAccess: "完全访问权限",
    modeReadOnly: "只读",
    modeArchitect: "架构",
    modeAsk: "每次询问",
    policyAutoAllowShort: "完全访问",
    policyAutoAllowDesc: "自动放行工具读写文件与执行命令",
    policyAskUser: "人工审批",
    policyAskUserDesc: "工具执行前弹出审批确认",
    policyReadOnly: "仅允许只读",
    policyReadOnlyShort: "仅只读",
    policyReadOnlyDesc: "仅允许读取与检索，拦截修改操作",
    policyDenyAll: "全部拒绝",
    policyDenyAllDesc: "拒绝全部工具执行请求",
    effortOff: "关闭",
    effortMinimal: "最低",
    effortLow: "低",
    effortMedium: "中",
    effortHigh: "高",
    effortMax: "最高",
    effortXhigh: "极高",
    sseDownLong: "实时连接已断开，正在自动重连…",
    listSeparator: "、",
    errUnreachable: "连不上本地服务",
    errMissingRequired: "请求缺少必填内容",
    errNotFound: "目标不存在或已关闭",
    errUnknownEndpoint: "接口不存在",
    errBadRequestBody: "请求格式不正确",
    errTooLarge: "内容超过大小上限",
    errUntrustedHost: "来源不被信任",
    failedWithHttp: "{fallback}（HTTP {status}）",
    failedWithHint: "{fallback}：{text}",
    noCodeChanges: "(暂无代码变更)",
    mergePreflightOk: "预检通过：可以合并",
    mergeTargetBranchFallback: "目标分支",
    mergedInto: "已合并到 {branch}",
    mergePreflightFailed: "预检未通过",
    mergeFailed: "合并失败",
    mergeConflicts: "{head}：{count} 个文件冲突",
    textWithReason: "{text}（{reason}）",
    refresh: "刷新",
    sourceFailed: "{source}失败",
    leadWithDetail: "{lead}：{raw}",
    sourceLiveEvents: "实时事件",
    liveEventUnparsable: "收到无法解析的实时事件",
    liveEventFailed: "处理实时事件失败",
    sourceUiUpdate: "界面更新",
    uiUpdateFailed: "界面更新失败",
    sourceLoadState: "读取状态",
    sourceLoadSkillState: "读取 Skill 状态",
    sourceProbe: "探测 {adapter}",
    sourceCloseSession: "关闭会话",
    sourceUnbind: "解除绑定",
    cancel: "取消",
    collapse: "收起",
    dismiss: "忽略",
    usageTotals: " · 累计 {total} tokens（入 {input} / 出 {output}）",
    contextUsageTitle: "上下文 {used} / {size} tokens{cost}{totalText}",
    statTurns: "{turns} 轮",
    statSent: "发 {chars} 字",
    statRecv: "收 {chars} 字",
    usageNotReportedTitle: "该 Agent 未上报上下文用量{totalText}",
    usageNotReportedWith: "用量未上报 · {parts}",
    usageNotReported: "用量未上报",
    sseDownShort: "实时连接已断开 · 正在重连",
    sseHost: "域名未获授权，请在本机核对可信域名后刷新",
    sseOrigin: "请求来源不匹配，请检查反向代理后刷新",
    sseLogin: "请检查登录状态并刷新页面",
    sseDenied: "访问被拒绝，请核对权限后刷新",
    sseService: "无法读取服务状态，请检查网络和服务后刷新",
    sseStream: "实时连接已关闭，请检查代理的流式传输并刷新",
    toastCount: "已发生 {count} 次",
    retryTitle: "重试「{source}」",
    retryAria: "重试：{source}",
    retry: "重试",
    close: "关闭",
    closeToastAria: "关闭提示：{source}",
    toastRegionAria: "操作提示",
    send: "发送",
    delete: "删除",
    expand: "展开",
    edit: "编辑"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/host.ts
  var host2 = {
    nav: "Agent Mesh",
    panel: "Agent 协同",
    newSession: "新建会话"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/quota.ts
  var quota2 = {
    sourceRefresh: "刷新订阅额度",
    sourceRefreshAll: "批量刷新订阅额度",
    windowGeneric: "窗口",
    weekShort: "周",
    windowLabel: "{win} 窗口",
    resetSoon: "即将重置",
    resetInDaysHours: "{days} 天 {hours} 小时后重置",
    resetInDays: "{days} 天后重置",
    resetInHoursMins: "{hours} 小时 {mins} 分后重置",
    resetInHours: "{hours} 小时后重置",
    resetInMins: "{mins} 分钟后重置",
    justNow: "刚刚",
    minsAgo: "{mins} 分钟前",
    hoursAgo: "{hours} 小时前",
    daysAgo: "{days} 天前",
    stateExhausted: "已触顶",
    stateNotLoggedIn: "未登录",
    stateUnavailable: "不可用",
    stateQueryFailed: "查询失败",
    creditsUnlimited: "Credits 不限量",
    creditsBalance: "Credits 余额 {balance}",
    creditsAvailable: "Credits 可用",
    creditsNoneWithBalance: "无额外 Credits（余额 {balance}）",
    creditsNone: "无额外 Credits",
    cliNoReadOnlyQuery: "订阅额度：官方 CLI 暂不支持只读查询",
    refreshingQuota: "正在刷新订阅额度…",
    quotaNotRefreshed: "未刷新订阅额度，点击下方刷新",
    lastRefreshed: "上次刷新：{time}",
    refreshing: "刷新中…",
    remainingPercent: "剩余 {percent}%",
    noBreakdown: "暂无额度明细",
    quotaAndPlan: "订阅额度与套餐",
    refreshQuota: "刷新额度",
    source: "来源：{source}",
    refreshedAt: "刷新时间：{time}（{ago}）",
    remainingUsed: "剩余 {remaining}%（已用 {used}%）",
    extraCredits: "附加额度：{credits}",
    minimaxNoQuota: "MiniMax Code CLI 暂未提供独立只读订阅额度命令（ACP /usage 仅显示单会话用量）。",
    dshNoQuota: "DeepSeek Harness 宿主暂未暴露公开的订阅额度查询接口。",
    agentNoQuota: "该智能体暂未接入官方只读订阅额度查询。",
    quotaHintRefresh: "尚未刷新订阅额度，点击右上角「刷新额度」即可调用官方只读命令查询（不触发模型推理）。",
    cliMissingNoQuota: "未在本机检测到该 CLI，无法查询订阅额度。"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/settings.ts
  var settings2 = {
    pageSubtitle: "管理本机已安装的官方 Agent CLI、默认配置与 Skill 同步。",
    tabAgents: "智能体",
    tabDefaults: "全局默认",
    tabSkills: "技能与同步",
    boardSubtitle: "连接档案、默认模型与运行中的会话。",
    tabActiveSessions: "活跃会话 ({count})",
    tabStartingSuffix: " · 启动 {count}",
    tabQueuedSuffix: " · 排队 {count}",
    tabSwarm: "协同{suffix}",
    redetect: "重新检测",
    redetectTitle: "立即重新扫描本机 Agent CLI（跳过检测缓存），不启动任何 Agent",
    sourceRedetect: "重新检测 Agent",
    detecting: "检测中…",
    discoveryCacheHintBefore: "刚安装 CLI 后点「重新检测」即可立即重新扫描。也可以在 Agent Mesh 仓库根目录运行 ",
    discoveryCacheHintAfter: " 做零推理连接检查（只握手并建会话，不发送提示词）。",
    discoveryCommandTitle: "检测时查找的命令",
    discoveryAria: "Agent CLI 检测指引",
    discoveryNoneUsable: "本机尚未检测到可用的 Agent CLI。",
    discoveryNoneFound: "尚未收到 Agent 列表。",
    discoveryInstallHint: "安装下列任一 CLI（或提示中的官方 ACP 适配器）后点击「重新检测」。已安装却未被识别时，点击下方卡片的「配置」，在「高级设置与启动路径」里指定可执行文件。",
    discoveryNoList: "本地服务还没有返回支持的 Agent 列表：可能仍在启动，或读取失败（见上方提示）。",
    supportedAgentsAria: "支持的 Agent",
    discoveryCardHint: "安装后点击「重新检测」；已安装却未识别时，在卡片「配置 → 高级设置与启动路径」里指定可执行文件。",
    phaseQueued: "排队",
    phaseStarting: "准备启动",
    phaseConnect: "建立连接",
    phaseInitialize: "初始化握手",
    phaseSessionNew: "创建会话",
    phaseSessionLoad: "恢复会话",
    purposeInteractive: "对话",
    purposeSwarm: "协同",
    purposeWarm: "预热",
    outcomeSucceeded: "启动成功",
    outcomeFailed: "启动失败",
    outcomeCancelled: "已取消",
    seconds: "{value} 秒",
    warmEconomy: "节省资源",
    warmBalanced: "均衡",
    warmResponsive: "响应优先",
    hitRate: "{percent}%（{hits}/{total}）",
    noSamples: "暂无样本",
    warmSummary: "对话预热 · {mode} · 空闲进程 {idle} · 准备中 {warming} · 命中率 {rate}",
    lastStateSuffix: "（上次状态）",
    warmLimitHint: "上限 {limit} 个，可在「全局默认」修改。命中率统计本次运行中成功领取预热的次数占尝试领取次数的比例。",
    warmIdleEntry: "已空闲 {idle} · 预计再保留 {remaining}",
    startupAria: "启动情况",
    startupSummary: "启动中 {active} · 排队 {queued}",
    disconnectedLastState: "（连接中断，显示上次状态）",
    adapterSlotsFull: "同一智能体的启动名额已满（{max} 个）",
    globalSlotsFull: "全局启动名额已满（{max} 个）",
    moreQueued: "还有 {count} 项排队中",
    recentStarts: "最近启动 ({count}) · {agent} {outcome}",
    cliMissingNotice: "{notes} 安装后点击「重新检测」，或在下方「高级设置与启动路径」里指定可执行文件。",
    cliNotFoundOnPathDot: "未在系统 PATH 或标准安装目录检测到该 CLI。",
    autoSaved: "已自动保存",
    saveFailed: "保存失败",
    modelCount: "{count} 模型",
    supportsEffort: "支持思考强度",
    modeCount: "{count} 运行模式",
    noAcpAdapter: "未安装 ACP 适配器",
    reprobe: "重新探测",
    followCliDefault: "跟随 CLI 默认",
    cliNoModelList: "该 CLI 未提供模型列表",
    pickAfterProbe: "探测后可选",
    runModeTitle: "各 CLI 原生声明的运行模式；如需自动放行工具调用请配置下方「权限策略」",
    cliNoModeSwitch: "该 CLI 未提供模式切换",
    defaultEffort: "默认思考 / 推理强度",
    permissionPolicy: "权限策略",
    workspaceMode: "工作区模式",
    advancedOpen: "▾ 高级设置与启动路径",
    advancedClosed: "▸ 高级设置与启动路径",
    discoveredCommand: "自动发现的 CLI 启动命令",
    cliNotFoundOnPath: "未在系统 PATH 或标准安装目录检测到该 CLI",
    executableOverride: "可执行文件覆盖路径（留空自动发现）",
    autoDiscoverPlaceholder: "留空自动发现",
    applyPath: "应用路径",
    toggleEnabledAria: "切换 {agent} 启用状态",
    modeCountShort: "{count} 模式",
    enabledClickToDisable: "已启用（点击停用）",
    disabledClickToEnable: "已停用（点击启用）",
    cliNotDetectedYet: "尚未在本机检测到该 CLI",
    collapseConfig: "收起配置",
    rosterSummary: "本机已就绪 {count} 个智能体 · 点击卡片调整默认模型与权限（自动保存）",
    refreshingQuotas: "刷新额度中…",
    refreshAllQuotas: "刷新全部额度",
    collapseMissing: "▾ 收起未安装的扩展 CLI（{count}）",
    showMissing: "▸ 更多可扩展 CLI（{count} 个未安装）",
    noRunningSessions: "当前没有运行中的外部 Agent 会话。",
    syncNative: "原生 {count}",
    syncRedundant: "重复 {count}",
    syncConflict: "冲突 {count}",
    syncLinked: "已链 {count}",
    syncMissing: "缺失 {count}",
    syncDangling: "悬空 {count}",
    previewing: "预演中…",
    syncing: "同步中…",
    previewDone: "预演完成：待同步 {count} 项",
    syncDone: "同步完成：新建 {count} 项链接",
    syncFailed: "同步失败",
    unknown: "未知",
    skillVisibility: "Skill 可见性",
    skillSourceSummary: "源目录：{dir} · {count} 个 Skill · 每家只走「原生读取」或「软链」其中一条，避免重复注入",
    skillSourceHint: "每家 CLI 要么自己读 ~/.agents/skills，要么靠软链；扫描后逐家标注",
    syncScope: "同步范围",
    projectDirPlaceholder: "项目目录",
    cleanDangling: "清理悬空链接",
    scan: "扫描",
    preview: "预演",
    syncLinks: "同步软链",
    frontmatterDiagnostics: "frontmatter 兼容性诊断（会让某些 CLI 直接看不见）",
    frontmatterIssue: "! {name}：{detail}",
    collapseDetails: "收起明细",
    expandDetailsCount: "展开明细（{count} 项异常）",
    expandDetails: "展开明细",
    alertReason: "：{reason}",
    nativeSummary: "原生可见 {native} · 重复 {redundant} · 冲突 {conflict}",
    linkSummary: "已链 {linked} · 缺失 {missing} · 冲突 {conflict}",
    saved: "已保存",
    approvalPolicy: "工具执行审批策略",
    approvalPolicyDesc: "外部 Agent 请求改文件或执行命令时的默认权限处理方式",
    defaultWorkspaceMode: "默认工作区模式",
    defaultWorkspaceModeDesc: "单任务可直接在当前目录执行，并行开发推荐独立工作树",
    chatPrewarm: "对话预热",
    chatPrewarmDesc: "仅为当前目录模式提前建会话，不发送提问。保存后按额度回收空闲进程，不关闭已用会话。在「活跃会话」查看命中率。",
    prewarmEconomyOption: "节省资源 · 不预热",
    prewarmBalancedOption: "均衡 · 最多 2 个",
    prewarmResponsiveOption: "响应优先 · 最多 4 个",
    defaultWorkDirDesc: "留空则自动跟随当前会话所在项目目录",
    followProjectPlaceholder: "自动跟随当前项目",
    saveSettings: "保存更改"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/skills.ts
  var skills2 = {
    confidenceConfirmed: "已确认",
    confidenceExpected: "预计",
    confidenceScanOnly: "仅目录",
    scopeGlobal: "全局",
    scopeProject: "项目",
    catalogNotCollected: "未采集：尚未缓存该 CLI 的 Skill 清单",
    catalogScanOnly: "该 CLI 不通告命令，仅目录扫描可列（{count} 项）",
    catalogConfirmedEmpty: "已确认：当前无可用 Skill",
    groupProject: "项目 Skill",
    groupProjectEmpty: "当前项目目录下暂无项目级 Skill",
    groupGlobal: "全局共享 Skill",
    groupGlobalEmpty: "暂无全局共享 Skill",
    groupNative: "CLI 原生与插件",
    groupNativeHint: "内置命令与自带扩展",
    groupNativeEmpty: "该 CLI 暂无原生命令或自带扩展",
    noEntries: "暂无条目",
    confidenceCounts: "已确认 {confirmed} · 预计 {expected} · 仅目录 {scanOnly}",
    rescanTitle: "重新扫描该 Agent 在当前目录能看到的 Skill",
    noWorkDir: "（无工作目录）",
    alignTitle: "把一条对齐留言预填到看板输入框：{command}",
    align: "对齐",
    boardIntro: "每个 Agent 自己通告的可用 Skill；「对齐」只预填留言，不直接发送",
    refreshAll: "全部刷新",
    noMembers: "协同里还没有成员。",
    defaultWorkDir: "默认工作目录",
    totalCount: "共 {count} 项",
    totalWithConfidence: "共 {count} 项（已确认 {confirmed} · 预计 {expected} · 仅目录 {scanOnly}）",
    filterGlobal: "全局共享",
    catalogTitle: "按项目查看各 Agent 可用 Skill",
    catalogIntro: "选择项目目录与单个 Agent，按项目 / 全局共享 / CLI 原生来源分类查看（只读零推理）。",
    refreshCurrent: "刷新当前",
    customCwd: "自定义 · {path}",
    otherPathPlaceholder: "或输入其他项目路径…",
    pathPlaceholder: "输入项目目录路径查看可用 Skill…",
    switchProject: "切换项目",
    pickProjectFirst: "请先选择一个项目目录或填写工作区路径。",
    noEnabledAgents: "当前没有已发现且启用的 Agent CLI。",
    notCollectedShort: "未采",
    searchPlaceholder: "搜索 Skill 名称或说明…",
    clear: "清空",
    noProjectSkills: "当前项目 .agents/skills 暂无专属 Skill",
    noMatch: "没有匹配「{query}」的 Skill。",
    noEntriesDot: "暂无条目。",
    groupCount: "{label}（{count}）"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/swarm.ts
  var swarm2 = {
    boardTitle: "协同看板",
    boardDescription: "查看 Swarm 协作图、留言板与成员实时过程",
    allActiveMembers: "全部活跃成员",
    blockedKilled: "已被终止",
    blockedStopped: "已暂停（stopped）",
    blockedProposed: "仍是待审批提案",
    blockedUnwakeable: "当前不可唤醒",
    blockedTargetFallback: "该目标",
    routeBlockedHint: "{subject} {label}，消息无法送达。请点击「返回协调者」回到协调者会话，或显式 @ 其他活跃成员。",
    reasonUnrecorded: "原因未记录",
    routeFailedHint: "{member} 上次回合失败：{reason}。继续发送将尝试唤醒该成员。",
    routeFailedConfirm: "已发送至 {target}，正在尝试唤醒 {member}（上次失败：{reason}）。",
    routeBusyHint: "{member} 正在执行本轮任务：消息已入队，将在本轮结束后自动送达。",
    routeBusyConfirm: "已发送至 {member}；消息已入队，将在本轮结束后自动送达。",
    routeWakeHint: "发送后将经留言板定向唤醒 {target}。",
    routeSentConfirm: "已发送至 {target}。",
    loadVersionFailed: "读取历史版本失败",
    commitNotCaptured: "未捕获",
    boardResultLabel: "@{sender} · 看板结果 #{seq}",
    signalAwaitingApproval: "等待审批：{title}",
    signalAwaitingCoordinator: "等协调者回复",
    senderYou: "你",
    sourceLoadSwarm: "读取协同",
    sourceLoadInbox: "读取注意力收件箱",
    roleCoordinator: "协调者",
    roleMember: "成员",
    roleSubAgent: "子 Agent",
    autonomyAuto: "自动派发",
    autonomySupervised: "派发需审批",
    inboxKindPermission: "权限审批",
    inboxKindBlocker: "阻塞提问",
    inboxKindProposal: "待批提案",
    inboxKindDeliverable: "待合并交付",
    inboxHost: "宿主",
    inboxRequestedBy: "发起 @",
    inboxCollapseDrawer: "收起分诊抽屉",
    inboxExpandDrawer: "展开分诊抽屉",
    inboxNeedsYou: "待你拍板",
    inboxTitle: "注意力收件箱",
    inboxExpand: "展开分诊",
    inboxEmpty: "暂无待你拍板的事项：权限、提案、阻塞与交付都会收拢到这里。",
    wrapperProtocol: "协作协议",
    wrapperCharter: "共享契约",
    wrapperObjective: "协同目标",
    wrapperBoardDelta: "看板增量",
    wrapperBoardPointer: "看板指针",
    wrapperProtocolSupplement: "协议补充",
    wrapperRoleInstructions: "角色说明",
    wrapperReviewContract: "评审契约",
    wrapperRolloverHandoff: "会话交接",
    wrapperSummary: "{label}{subject}{range} · {lines} 行",
    wrapperCollapseRaw: "收起系统包装原文",
    wrapperExpandRaw: "展开系统包装原文（只读展示，不改动原始数据）",
    wrapperInjected: "系统注入 · {label}",
    collapseRaw: "收起原文",
    expandRaw: "展开原文",
    worktreeHealth: "@{name} 的工作树{problem}：{detail}（不会静默改用主目录）",
    worktreeMissing: "缺失",
    worktreeInvalid: "无效",
    worktreeNoDiagnosis: "未提供诊断",
    restoreToGraph: "恢复到工作图",
    interruptedSwarms: "中断的协同 {count}",
    interruptedHint: "重启后不会自动拉起进程；恢复只重新挂载状态、成员与留言板",
    interruptedPill: "已中断",
    interruptedMeta: "{members} 成员 · 留言 #{seq} · 原状态 {status}",
    interruptedAt: "中断于 {time} · {id} · {file}",
    restoreTitle: "重新挂载成员名册、留言板与仍存在的 Worktree；不会启动任何 ACP 进程或发送模型请求",
    restoring: "恢复中…",
    coldResumed: "已冷恢复：{count} 个旧会话归档至 sessionHistory，所有非终止成员停驻为 waiting；点「继续」或发送消息才会拉起新会话。",
    subAgentTag: "子",
    readOnlyVersion: "只读 v{version}",
    versionSwitchTitle: "切换会话版本：历史版本只读回看，不触发任何 ACP 调用",
    versionCurrentSuffix: " · 当前",
    versionReadOnlySuffix: " · 只读",
    effortChip: "推理:{effort}",
    dispatchedBy: "由 @{member} 分发",
    worktreeChip: "工作树 {branch}",
    readOnlyReplay: "只读回看 v{version} · commit {commit}",
    replayReason: " · 原因：{reason}",
    loadingHistory: "正在读取历史对话记录…",
    historyLoadFailed: "无法读取历史记录：{error}",
    versionNoTranscript: "该版本没有已保存的对话记录。",
    noLiveOutput: "暂无实时输出记录，成员开始工作后会在这里实时流式展示工具调用与回复。",
    noActiveSession: "该成员尚未建立活动会话。",
    directInstructPlaceholder: "直接 @{name} 追加指令…",
    skipKilled: "已终止",
    skipEdgePaused: "连线已熔断",
    skipRateLimited: "触发限流",
    skipEpochBudget: "预算已耗尽",
    skipPairHardCap: "往返达上限",
    skipTextOnlyPause: "互@已熔断",
    skipReviewRoundCap: "评审达上限",
    skipJoinBarrier: "屏障汇总中",
    skipProposed: "待审批未启动",
    filterAll: "全部",
    filterAttention: "需关注",
    searchPostsPlaceholder: "搜索留言…",
    replayLive: "实时",
    replayPosition: "回放 #{seq} / #{max}",
    replayAria: "留言板时间线回放",
    backToLive: "回到实时",
    noMatchingPosts: "没有匹配的留言。",
    urgent: "紧急",
    reviewUndelivered: "送审未生效",
    undelivered: "未送达",
    deferred: "暂缓",
    boardComposerPlaceholder: "发消息到看板（支持 @成员名）…",
    postBrief: "任务书",
    postDirective: "指令",
    postHandoff: "交接",
    postQuestion: "提问",
    postBlocker: "阻塞",
    postReviewRequest: "请求评审",
    postResult: "结果",
    postAck: "确认",
    postStatusUpdate: "进展",
    filterByMemberTitle: "点击筛选 {label} 的相关留言",
    startSwarm: "发起协同",
    noAgentForSwarm: "尚未检测到可用的 Agent CLI：安装后点击「重新检测」，或在「智能体」中指定 CLI 路径。",
    coordinatorPickerTitle: "统筹这次协同的会话或新建 Agent",
    currentSessionSuffix: " · 当前会话",
    newAgentOption: "新建 · {agent}",
    autonomy: "自主度",
    autonomyTitle: "决定成员派发是直接开工，还是先落成需要你审查的灰色提案",
    autonomyAutoOption: "{label}（直接开工）",
    autonomySupervisedOption: "{label}（先审提案）",
    allowedAgents: "允许参与",
    objective: "目标",
    objectivePlaceholder: "这次协同要完成什么",
    startSwarmTitle: "默认允许成员在各自工作区内读写文件与执行命令",
    starting: "发起中…",
    collapseInlineEdit: "收起内联编辑",
    clickToInlineEdit: "点击灰卡展开内联编辑",
    noTaskBrief: "（无任务说明）",
    collapseInlineEditArrow: "▲ 收起内联编辑",
    expandInlineEditArrow: "▾ 点击展开内联编辑（适配器 / 模型 / 思考档位 / 权限 / 工作区 / 任务简报）",
    approveStart: "批准启动",
    park: "停驻",
    editInPlace: "就地编辑",
    deleteProposalTitle: "只删除这一张待审灰卡，不影响同批其他提案",
    adapter: "适配器",
    followDefaultModel: "跟随默认模型",
    followDefaultModelPlaceholder: "留空跟随默认模型",
    reasoningTier: "思考档位",
    followDefault: "跟随默认",
    effortPlaceholder: "如 high（留空跟随默认）",
    permission: "权限",
    workspace: "工作区",
    taskBrief: "任务简报",
    taskBriefPlaceholder: "该成员负责的具体任务与完成标准…",
    proposalSaveHint: "保存后立即持久化；批准启动时按这里的配置创建会话与工作树。",
    saveDraftTitle: "保存草案修改",
    saving: "保存中…",
    saveChanges: "保存修改",
    memberTotal: "共 {count} 个成员（含分发的子 Agent）",
    collapseForm: "收起表单",
    dispatchNewMember: "＋ 派发新成员",
    proposedParkedSummary: "待审提案 {proposed} · 已停驻 {parked}",
    approveAndStart: "批准并启动",
    createParkedOnly: "仅创建停驻",
    rejectWithFeedback: "驳回并反馈",
    approvedParked: "已批准 · 停驻中（无会话）",
    start: "启动",
    reject: "驳回",
    memberNameOptional: "成员名（可选）",
    memberNamePlaceholder: "如 frontend / reviewer",
    leaveEmptyDefault: "留空用默认",
    reasoningEffort: "推理强度",
    cliNotProvided: "该 CLI 未提供",
    parentNode: "上级节点",
    parentNodeTitle: "新成员挂在该节点下（depth < 2 才能继续分发子节点）",
    coordinatorOption: "@coordinator · 协调者",
    taskDescription: "任务说明",
    taskDescriptionPlaceholder: "交代该成员负责的具体任务与完成标准…",
    dispatchNowHint: "立即创建会话并开工",
    dispatchSupervisedHint: "受控自主度下只落成待审灰卡，不创建会话或工作树",
    dispatchMember: "派发成员",
    dispatching: "派发中…",
    dispatchNow: "立即派发",
    submitDraft: "提交草案",
    worktreeDiffTitle: "@{member} 工作树 Diff",
    slotConfigAria: "配置协同 Agent 参数",
    followGlobalModelWith: "跟随全局模型（{label}）",
    followGlobalModel: "跟随全局模型",
    probing: "探测中…",
    modelIdPlaceholder: "模型 ID（留空用默认）",
    memberNameLabel: "成员名称（同步到胶囊与协作图）",
    memberNameInputPlaceholder: "如 {example}（留空自动命名，回车完成）",
    slotPermissionTitle: "默认继承本次协同的权限上限",
    fullAccessReadWrite: "完全访问权限（可读写）",
    readOnlyReview: "仅只读（适合审查/调研）",
    followGlobalWith: "跟随全局（{label}）",
    isolatedRecommended: "独立工作树（推荐）",
    sharedCurrentDir: "共享当前目录",
    reasoningThinkingEffort: "推理 / 思考强度",
    effortFollowAdapterTitle: "跟随适配器全局默认（设置 → 该智能体 → 默认思考强度）",
    followGlobal: "跟随全局",
    slotScopeHint: "只作用于这个 Swarm 成员；当前会话自己的模型 / 权限 / 工作区由下方输入框的选择器控制，两者互不覆盖。",
    removeMember: "移除成员",
    slotChipTitle: "点击调整该 Agent 的模型、推理强度与工作区",
    remove: "移除",
    addAgentTitle: "添加指定 Agent 并配置模型与推理强度（支持输入 @ 或 ↑↓ 回车选择）",
    addAgentButton: "＋ @Agent",
    autonomySupervisedToggleTitle: "当前：协调者派发新 Agent 前先在工作图出灰卡等你批准；点击切换为「自动派发」",
    autonomyAutoToggleTitle: "当前：协调者派发新 Agent 时直接创建工作树并启动；点击切换为「派发需审批」",
    swarmChipMeta: "{count} 成员 · {used}/{limit}",
    rightWorkGraph: "右侧工作图",
    actorUser: "用户",
    objectiveConflict: "版本冲突，未覆盖目标。请核对最新内容后再操作。",
    objectiveUpdateFailed: "未能更新协同目标",
    sameAsCurrent: "与当前相同",
    reasonLabel: "原因：{reason}",
    versionChangedPickAgain: "版本已变更，请重新选择",
    restoreCreatesVersion: "恢复后将创建新版本",
    confirmRestore: "确认恢复",
    restoreThisVersion: "恢复此版本",
    restoreOriginalRequest: "恢复原始诉求",
    objectiveEditedMeanwhile: "编辑期间目标已更新，草稿已保留。请先核对上方最新内容。",
    objectiveCounter: "协同目标 · {length}/300",
    changeReasonRequired: "变更原因（必填）",
    lockObjectiveHint: "锁定目标，协调者仍可更新工作重点",
    reviewedContinueEditing: "已核对新版，继续编辑",
    saveObjective: "保存目标",
    objectiveHeader: "协同目标 · Goal",
    objectiveLocked: "已锁定",
    objectiveAutoMaintained: "自动维护",
    originalRequest: "原始诉求",
    noObjective: "未设置目标",
    lastFocus: "最后重点",
    currentFocus: "当前重点",
    deliverySummary: "交付摘要",
    objectiveUnchanged: "目标无更新",
    waitingCoordinatorUpdate: "等待协调者更新",
    collapseHistory: "收起历史",
    history: "历史",
    unlock: "解锁",
    lock: "锁定",
    savingEllipsis: "正在保存…",
    noObjectiveChanges: "尚无目标变更",
    originalRequestByUser: "原始诉求 · 用户",
    archiveClosed: "已结束",
    archiveSleeping: "已休眠",
    historyLoadFailedShort: "读取历史失败",
    loadingHistoryShort: "正在读取历史…",
    swarmHistory: "协同历史",
    backToWorkbench: "返回工作台",
    searchHistoryPlaceholder: "搜索标题或目标",
    searchHistoryAria: "搜索协同历史",
    search: "搜索",
    allProjects: "所有项目",
    currentProject: "当前项目",
    prevPage: "上一页",
    pageInfo: "第 {page} 页 · 共 {total} 条",
    nextPage: "下一页",
    noMatchingHistory: "没有匹配的协同历史",
    archiveRowMeta: "{status} · {members} 成员 · 留言 #{seq} · {time}",
    filterProject: "筛选项目：{project}",
    viewRecord: "查看记录",
    backToHistoryList: "返回历史列表",
    archiveReadOnly: "只读 · 查看不会启动智能体",
    archiveRestoreTitle: "仅恢复工作图；继续成员或发送消息才会启动会话",
    archiveTabsAria: "历史看板或成员对话",
    archiveBoardTab: "历史看板 · {count} 成员",
    archiveMemberTab: "@{name} · {adapter} 对话",
    conversationVersionsAria: "对话版本",
    goalLine: "目标：{goal}",
    currentFocusLine: "当前重点：{focus}",
    resultLine: "交付结果：{result}",
    memberProgress: "成员进展（{count}）",
    noProgressSummary: "暂无进展摘要",
    olderPosts: "更早留言",
    newerPosts: "较新留言",
    noPosts: "暂无留言",
    archiveIncomplete: "归档不完整，仅显示已保存的对话。",
    olderConversation: "更早对话",
    newerConversation: "较新对话",
    versionNoSavedConversation: "此版本暂无已保存的对话",
    worktreeHealthShort: "工作树{problem}：{detail}（不会静默改用主目录）",
    proposalLine: "提案：{brief}",
    pendingReview: "待审",
    gatePassedClean: "门禁已通过（工作树暂无未合并改动）",
    gateFailed: "门禁未通过：{command}",
    gateVerifyFailed: "verify 命令失败",
    gateBadgeTitle: "WorktreeGate 通过 · {kind} · {ms}ms{pending}",
    gatePendingFiles: " · {count} 个文件待合并",
    gateKindReview: "评审",
    gateKindResult: "结果",
    signalDoing: "在做：{doing}",
    signalPlan: "计划：{plan}",
    signalWaitingFor: "等 @{member}",
    signalError: "错误：{error}",
    pausedLine: "已暂停：唤醒已屏蔽，点击「继续」按挂起游标续推未送达的消息",
    gatePassedBadge: "门禁通过",
    worktreeStatusTitle: "Worktree 状态：{branch} · {path}",
    versionSwitchTitleShort: "切换会话版本（历史版本只读回看）",
    resumeTitle: "恢复为待命，并按挂起游标续推未送达的留言",
    pauseTitle: "取消该成员正在运行的 ACP 回合并暂停，暂停期间不再被唤醒",
    continue: "继续",
    pause: "暂停",
    addChildTitle: "以 @{member} 为上级新增一个子节点（depth {depth}）",
    addChild: "+ 子节点",
    liveActivity: "实时过程",
    board: "看板",
    worktreeBrokenContinueTitle: "工作树异常，继续会被拒绝并给出诊断",
    continueTitle: "为该成员创建新 ACP 会话并衔接留言板游标",
    diffMergeTitle: "查看工作树 Diff 并做一次保守的合并预检（dry-run，不真正合并）",
    diffMerge: "Diff & 合并",
    rolloverTitle: "开启新上下文会话（保留工作树与改动，旧会话存档可回看）",
    rolloverSession: "切换新会话",
    newSession: "新会话",
    stopMemberTitle: "停止该成员及其分发的子 Agent（保留工作树）",
    joinWaitingTitle: "Fork-Join 汇合中：等待 {members}",
    joinWaitingNone: "无",
    proposedCount: "待审提案 {count}{parked}",
    parkedSuffix: " · 已停驻 {count}",
    addChildHeader: "新增子节点 · 上级 @{parent}",
    autoNamePlaceholder: "留空自动命名",
    permissionWorkspace: "权限 / 工作区",
    readWrite: "可读写",
    childBriefPlaceholder: "给 @{parent} 的子节点写一句清晰分工说明…",
    creating: "创建中…",
    createChild: "创建子节点",
    replayViewAt: "回放视角：截至 #{seq}",
    diffAndMergeTitle: "@{member} 工作树 Diff 与安全合并",
    confirmMergeBack: "确认合并回主分支",
    mergeBackQuestion: "将 @{member} 合并回主分支？",
    mergeWorktree: "合并工作树",
    merging: "合并中…",
    runMerge: "执行合并",
    charterHeader: "共享契约 · Charter",
    workingWaiting: "工作中 {working} · 待命 {waiting}",
    activeMembers: "活跃成员 {active}/{total}",
    messageSeq: "留言 #{seq}",
    joinChip: "汇合 {id} · 剩 {remaining}",
    pausedEdges: "熔断边 {count}",
    attentionChip: "需关注：{reason}",
    autonomyChipTitle: "自主度：决定 swarm_spawn 是直接开工，还是先落成待审提案",
    autonomyChip: "自主度：{label}",
    startingEllipsis: "启动中…",
    rejectFeedbackPlaceholder: "驳回修改意见（可选，将回投给发起者重新规划）",
    graphHint: "点击节点卡聚焦对话或编辑提案；暂停、+ 子节点与门禁合并均可在图上直接操作",
    proposalEditHeader: "提案编辑 · @{name}（点击图上其他灰卡切换）",
    approvedParkedCount: "已批准停驻 ({count})",
    topoWorktreeHealth: "工作树{problem}：{detail}",
    topoCheckDirectory: "请检查目录",
    edgeTitle: "{from} {arrow} {to} · {hops} 次往返{latest}{paused}",
    edgeLatestSuffix: " · 最新通讯",
    edgePausedSuffix: " · 已暂停：{reason}",
    edgeUnknownReason: "未知原因",
    stepReadDiff: "读取 Diff",
    stepSafetyCheck: "安全检查",
    precheckNotRun: "合并预检未执行",
    precheckFailed: "合并预检失败",
    stepApprovePermission: "审批权限",
    stepApproveProposal: "审批提案",
    stepRejectProposal: "驳回提案",
    stepMergePrecheck: "合并预检",
    noActiveSwarm: "当前没有进行中的 Swarm 协同。在左侧聊天框点击「协同」或输入 /swarm 任务目标 即可一键启动。",
    runningSessions: "运行中的 Agent 会话 ({count})",
    backgroundSession: "独立后台会话",
    jumpToLinkedTitle: "点击跳转到关联对话",
    notLinkedTitle: "未关联到活跃对话窗口，可直接关闭",
    open: "打开",
    stepSwitchAutonomy: "切换自主度",
    stepDeleteDraft: "删除草案",
    stepStartMember: "启动成员",
    stepPauseMember: "暂停成员",
    stepResumeMember: "继续成员",
    stepPostMessage: "发送留言",
    openFullscreenTitle: "在全屏双栏工作台打开同一份可交互工作图（选中节点同步）",
    noFullscreenPage: "当前界面没有可用的全屏协同页。",
    enlarge: "放大",
    autonomyToggleTitle: "派发需审批：先出灰卡等你批准；自动派发：直接建工作树启动",
    wakeBudgetTitle: "唤醒预算 {used}/{limit}",
    topUpBudget: "补充预算",
    hibernateTitle: "保留看板和工作树，释放运行资源；可从协同历史恢复",
    hibernateSwarm: "休眠协同",
    hibernating: "休眠中…",
    hibernate: "休眠",
    closeSwarmTitle: "结束协同；历史只读，不能继续。若还要继续，请改用休眠。",
    closeSwarm: "关闭协同",
    restoreDefaultsTitle: "关闭协同后自动恢复原默认模型/推理强度",
    restoreOnClose: "关闭时将自动恢复 {count} 项 CLI 持久化偏好",
    collapseStartForm: "收起发起表单",
    workbenchHint: "全屏与右侧 Dock 复用同一份可交互工作图：卡片上可直接暂停/继续、+ 子节点、Diff & 合并。",
    topoWorking: "工作中",
    topoStandby: "待命中",
    topoWaiting: "等待中",
    topoStarting: "启动中",
    proposalClickToEdit: "待审提案（点击编辑）",
    pausedWakeBlocked: "已暂停 · 唤醒已屏蔽",
    waitingForMember: "等待 @{member}",
    coordinatorRole: "统筹拆解、派发与合流",
    ready: "已就绪",
    topologyAria: "成员信号流拓扑",
    dispatchedLink: "{from} 分发了 {to}",
    dispatchedStandby: "{parent} 分发了 {count} 名待命成员",
    approve: "批准",
    deleteShort: "删",
    resumeShortTitle: "恢复待命并续推挂起消息",
    pauseShortTitle: "暂停该成员并取消当前回合",
    addChildShortTitle: "以 @{member} 为上级新增子节点",
    diffMergeShortTitle: "查看 Diff 并执行安全合并预检",
    memberDiffTitle: "查看该成员工作树 Diff",
    stopMemberShortTitle: "停止该成员及其子 Agent（保留工作树）",
    turnsSuffix: " · {turns} 轮",
    scopeLine: "\n分工：{scope}",
    branchLine: "\n分支：{branch}",
    versionsTitle: "共 {count} 个会话版本，点击查看历史",
    turnsSuggestRollover: "{turns} 轮·建议新会话",
    foldedTitle: "已折叠 {count} 名尚未发帖的待命成员：{names}",
    foldedLabel: "待命中 · {count} 名未发帖成员",
    expandCount: "展开 ({count})",
    foldMembers: "折叠 {count} 名未发帖待命成员",
    focusModel: "模型 {model}",
    focusEffort: "推理 {effort}",
    focusWsInherit: "工作区 当前目录",
    focusWsIsolated: "工作区 独立工作树",
    stepSwitchModel: "切换模型",
    stepSwitchEffort: "切换思考强度",
    stepSwitchMode: "切换运行模式",
    stepSwitchPolicy: "切换权限策略",
    stepReadMemberDiff: "读取成员 Diff",
    stepInterruptMember: "中断成员回合",
    interruptFailed: "中断失败",
    noSwarmToSend: "未找到进行中的协同，无法发送。",
    stepSendSwarmMessage: "发送协同消息",
    sendSwarmMessageFailed: "发送协同消息失败",
    noMemberSessionTrace: "该成员尚未建立活动会话，暂无会话轨迹。",
    memberNoSavedOutput: "@{member} 的会话暂无已保存的输出；开始工作后会在这里实时展示工具调用与回复。",
    loadingMemberTrace: "正在读取 @{member} 的会话轨迹…",
    awaitingApprovalCount: "等待你的授权（{count} 项）",
    memberDiffReadTitle: "读取该成员工作树的 Diff（只读，不触发任何 Agent 调用）",
    loadingEllipsis: "读取中…",
    backToCoordinatorTitle: "回到协调者主会话",
    backToCoordinator: "返回协调者",
    focusRouteTitle: "消息经留言板定向送达该成员；输入 @其他成员 或 @all 可切换目标",
    backToCoordinatorSendTitle: "回到协调者会话继续发送",
    focusPlaceholder: "向 @{member} 发送消息（Enter 发送，Shift+Enter 换行，可用 @其他成员 改路由）",
    focusInputAria: "向聚焦成员 @{member} 发送消息",
    noSessionNoModel: "该成员当前无活动会话，无法调整模型",
    adjustMemberModel: "调整 @{member} 的模型与推理设置",
    readOnlyCeiling: "受本次协同只读上限限制，无法放开写权限",
    noSessionNoPolicy: "该成员当前无活动会话，无法调整权限",
    adjustMemberPolicy: "调整 @{member} 的工具执行权限",
    stopMemberTurn: "停止 @{member} 当前回合",
    sendEnter: "发送（Enter）",
    usageUnknown: "用量未知",
    usageNotReported: "未上报",
    usageWithTurns: "{total}（{turns}/{attempts} 回合）",
    averageMs: "{ms} ms（{n} 次）",
    timingHeader: "分阶段耗时 · 平均值",
    timingSession: "会话获取：{value}",
    timingDispatch: "调度到发送：{value}",
    timingFirstEvent: "发送到首事件：{value}",
    timingTool: "工具占用：{value}",
    timingNote: "首事件含思考、文字或工具活动。工具按有调用的回合计，回合内重叠时间只算一次。各项不可相加。",
    runSince: "本次运行自 {started} 起，冷恢复后重新计数。",
    statAttempts: "执行回合",
    statPromptChars: "提示字符",
    statPeak: "单轮峰值",
    turnOutcomes: "回合返回 {completed} · 进行中 {inFlight} · 取消 {cancelled} · 失败 {failed}",
    toolFailures: "工具调用失败 {count} 次。回合返回不代表任务成功，请查看执行日志。",
    memberCost: "成员开销",
    sortedByPromptChars: "按提示字符降序",
    colTurns: "回合",
    tokensReported: "已上报 {total} Token · 输入 {input} / 输出 {output}",
    noTokenStats: "没有可用的 Token 统计。",
    tokensNotReported: "Token 未上报，提示字符数不代表用量。",
    zeroUsageTurns: "{count} 个回合返回全零用量，未计入统计，不代表免费。",
    boardMessages: "看板消息",
    foldedPercent: "折叠 {percent}%",
    noMessages: "暂无消息",
    postsDelivered: "投递 {posts} 条 · 折叠 {folded} 条（{chars} 字符）",
    noTurnsYet: "本次运行还没有执行回合。",
    taskReviews: "任务验收",
    boardHistory: "看板历史",
    boardHistoryIncomplete: "看板历史不完整，以下仅统计可读记录。",
    passedAssigned: "通过 / 分配",
    pendingCount: "待完成",
    returnedCount: "退回次数",
    reviewSummary: "送审 {submitted} 次 · 首次通过 {firstPass} 项 · 返工后通过 {afterRework} 项",
    noFormalReviews: "暂无正式验收任务。",
    undeliveredHandoffs: "有 {count} 次交接未送达",
    metricsLoadFailed: "无法读取协作效率",
    efficiency: "协作效率",
    lastUpdated: "上次更新 {time}",
    loadingStats: "正在读取统计…",
    stillShowingLast: "，仍显示上次结果。",
    workGraph: "工作图",
    boardTab: "看板 ({count})",
    swarmBarMeta: "{count} 成员{subAgents} · 预算 {used}/{limit}",
    subAgentsSuffix: "（含 {count} 子 Agent）",
    purposeSwarmLabel: "协同"
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/zh/index.ts
  var zh = {
    chat: chat2,
    common: common2,
    host: host2,
    quota: quota2,
    settings: settings2,
    skills: skills2,
    swarm: swarm2
  };

  // packages/dsh-plugin-agent-mesh/ui/src/i18n/index.ts
  var NS = "agentMesh";
  var LANG_PROBE_KEY = "__agentMeshLang";
  var DICTIONARIES = { zh, en };
  function tableFor(lang) {
    return DICTIONARIES[lang];
  }
  __name(tableFor, "tableFor");
  function normalizeLang(value) {
    if (typeof value !== "string") return null;
    const tag = value.trim().toLowerCase();
    if (!tag) return null;
    return tag === "zh" || tag.startsWith("zh-") || tag.startsWith("zh_") ? "zh" : "en";
  }
  __name(normalizeLang, "normalizeLang");
  function hostLang() {
    const locale = appCtx?.locale;
    if (!locale) return null;
    try {
      const snapshot2 = typeof locale.getLocale === "function" ? locale.getLocale() : null;
      const active = normalizeLang(snapshot2?.active);
      if (active) return active;
      if (typeof locale.bind !== "function") return null;
      const probed = locale.bind(NS)(LANG_PROBE_KEY);
      return probed === LANG_PROBE_KEY ? null : normalizeLang(probed);
    } catch (error) {
      console.warn("[agent-mesh] host locale lookup failed; falling back to the document language:", error);
      return null;
    }
  }
  __name(hostLang, "hostLang");
  function documentLang() {
    if (typeof document === "undefined") return null;
    const fromDocument = normalizeLang(document.documentElement?.lang);
    if (fromDocument) return fromDocument;
    return typeof navigator === "undefined" ? null : normalizeLang(navigator.language);
  }
  __name(documentLang, "documentLang");
  function currentLang() {
    return hostLang() ?? documentLang() ?? "zh";
  }
  __name(currentLang, "currentLang");
  function intlLocale() {
    return currentLang() === "zh" ? "zh-CN" : "en-US";
  }
  __name(intlLocale, "intlLocale");
  function interpolate(template, params) {
    if (!params) return template;
    return template.replace(
      /\{(\w+)\}/g,
      (match, name) => Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    );
  }
  __name(interpolate, "interpolate");
  function templateFor(lang, key) {
    const dot = key.indexOf(".");
    if (dot <= 0) return void 0;
    return tableFor(lang)[key.slice(0, dot)]?.[key.slice(dot + 1)];
  }
  __name(templateFor, "templateFor");
  function tr(key, ...args) {
    const params = args[0];
    const template = templateFor(currentLang(), key) ?? templateFor("zh", key) ?? key;
    return interpolate(template, params);
  }
  __name(tr, "tr");
  function hostDictionaries() {
    return {
      zh: { ...zh.host, [LANG_PROBE_KEY]: "zh" },
      en: { ...en.host, [LANG_PROBE_KEY]: "en" }
    };
  }
  __name(hostDictionaries, "hostDictionaries");
  var dictionaries = { zh: tableFor("zh"), en: tableFor("en") };

  // packages/dsh-plugin-agent-mesh/ui/src/api.ts
  var ApiError = class extends Error {
    static {
      __name(this, "ApiError");
    }
    status;
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  };
  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        "content-type": "application/json",
        ...options.headers || {}
      }
    });
    if (res.type === "opaqueredirect") throw new ApiError(302, "Redirect");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, data.error || `HTTP ${res.status}`);
    }
    return data;
  }
  __name(apiJson, "apiJson");
  function serverErrorHints() {
    return [
      [/failed to fetch|networkerror|load failed/i, tr("common.errUnreachable")],
      [/missing required/i, tr("common.errMissingRequired")],
      [/not found/i, tr("common.errNotFound")],
      [/unknown agent mesh endpoint/i, tr("common.errUnknownEndpoint")],
      [/request body must be/i, tr("common.errBadRequestBody")],
      [/too large/i, tr("common.errTooLarge")],
      [/untrusted host/i, tr("common.errUntrustedHost")]
    ];
  }
  __name(serverErrorHints, "serverErrorHints");
  function describeError(error, fallback) {
    const raw = error instanceof Error ? error.message : String(error ?? "");
    const http = /^HTTP (\d+)$/.exec(raw);
    if (http) return tr("common.failedWithHttp", { fallback, status: http[1] });
    for (const [pattern, text] of serverErrorHints()) {
      if (pattern.test(raw)) return tr("common.failedWithHint", { fallback, text });
    }
    console.warn("[agent-mesh] request failed:", raw);
    return fallback;
  }
  __name(describeError, "describeError");
  var sessionUrl = /* @__PURE__ */ __name((sessionId, suffix) => `/agent-mesh/api/sessions/${encodeURIComponent(sessionId)}${suffix}`, "sessionUrl");
  async function loadSessionDiff(sessionId) {
    const data = await apiJson(sessionUrl(sessionId, "/diff"));
    return `branch: ${data.branch || "(detached)"}
${data.diffText || tr("common.noCodeChanges")}`;
  }
  __name(loadSessionDiff, "loadSessionDiff");
  async function mergeSession(sessionId, options = {}) {
    const { dryRun = false, strategy = "merge", commitMessage } = options;
    return apiJson(sessionUrl(sessionId, "/merge"), {
      method: "POST",
      body: JSON.stringify({
        strategy,
        dryRun,
        ...commitMessage ? { commitMessage } : {}
      })
    });
  }
  __name(mergeSession, "mergeSession");
  async function closeAcpSession(sessionId, options = {}) {
    const removeWorktree = Boolean(options.worktree);
    return apiJson(sessionUrl(sessionId, "/close"), {
      method: "POST",
      body: JSON.stringify({ removeWorktree, deleteBranch: removeWorktree, force: true })
    });
  }
  __name(closeAcpSession, "closeAcpSession");
  function describeMerge(result, dryRun) {
    if (result?.ok) {
      if (dryRun) return tr("common.mergePreflightOk");
      const branch = result.targetBranch || tr("common.mergeTargetBranchFallback");
      return tr("common.mergedInto", { branch });
    }
    const count2 = (result?.conflictedFiles || []).length;
    const head = dryRun ? tr("common.mergePreflightFailed") : tr("common.mergeFailed");
    const text = count2 ? tr("common.mergeConflicts", { head, count: count2 }) : head;
    const reason = result?.message;
    return reason ? tr("common.textWithReason", { text, reason }) : text;
  }
  __name(describeMerge, "describeMerge");
  async function cancelSession(sessionId) {
    return apiJson(sessionUrl(sessionId, "/cancel"), {
      method: "POST",
      body: JSON.stringify({})
    });
  }
  __name(cancelSession, "cancelSession");
  async function cancelAsk(requestKey) {
    return apiJson("/agent-mesh/api/ask/cancel", {
      method: "POST",
      body: JSON.stringify({ requestKey })
    });
  }
  __name(cancelAsk, "cancelAsk");
  async function steerSession(sessionId, payload) {
    return apiJson(sessionUrl(sessionId, "/steer"), {
      method: "POST",
      body: JSON.stringify(payload)
    });
  }
  __name(steerSession, "steerSession");
  async function rewindSession(sessionId, cursorId) {
    return apiJson(sessionUrl(sessionId, "/rewind"), {
      method: "POST",
      body: JSON.stringify({ cursorId })
    });
  }
  __name(rewindSession, "rewindSession");
  async function forkSession(sessionId, options = {}) {
    return apiJson(sessionUrl(sessionId, "/fork"), {
      method: "POST",
      body: JSON.stringify(options)
    });
  }
  __name(forkSession, "forkSession");
  async function setSessionModel(sessionId, modelId) {
    return apiJson(sessionUrl(sessionId, "/model"), {
      method: "POST",
      body: JSON.stringify({ modelId })
    });
  }
  __name(setSessionModel, "setSessionModel");
  async function setSessionMode(sessionId, modeId) {
    return apiJson(sessionUrl(sessionId, "/mode"), {
      method: "POST",
      body: JSON.stringify({ modeId })
    });
  }
  __name(setSessionMode, "setSessionMode");
  async function setSessionConfigOption(sessionId, configId, value) {
    return apiJson(sessionUrl(sessionId, "/config-option"), {
      method: "POST",
      body: JSON.stringify({ configId, value })
    });
  }
  __name(setSessionConfigOption, "setSessionConfigOption");
  async function setSessionPermissionPolicy(sessionId, permissionPolicy) {
    return apiJson(sessionUrl(sessionId, "/permission-policy"), {
      method: "POST",
      body: JSON.stringify({ permissionPolicy })
    });
  }
  __name(setSessionPermissionPolicy, "setSessionPermissionPolicy");
  async function decideApproval(approvalId, payload) {
    return apiJson(`/agent-mesh/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
  }
  __name(decideApproval, "decideApproval");
  async function saveSettings(settings3) {
    return apiJson("/agent-mesh/api/config", {
      method: "POST",
      body: JSON.stringify(settings3)
    });
  }
  __name(saveSettings, "saveSettings");
  async function runSkillSync(options) {
    return apiJson("/agent-mesh/api/skills/sync", {
      method: "POST",
      body: JSON.stringify(options)
    });
  }
  __name(runSkillSync, "runSkillSync");
  async function deleteBinding(dshSessionId) {
    return apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
      method: "DELETE"
    });
  }
  __name(deleteBinding, "deleteBinding");

  // packages/dsh-plugin-agent-mesh/ui/src/runtime-events.ts
  function setStartup(store2, startup) {
    store2.startup = startup;
    store2.startupReceivedAt = Date.now();
  }
  __name(setStartup, "setStartup");
  function handleRuntimeEvent(ev, store2) {
    if (ev.type === "startup_updated" && ev.startup) {
      setStartup(store2, ev.startup);
    } else if (ev.type === "approval_requested" && ev.approval) {
      const approval = ev.approval;
      if (!store2.pendingApprovals.some((a) => a.id === approval.id)) {
        store2.pendingApprovals = [...store2.pendingApprovals, approval];
      }
    } else if (ev.type === "approval_resolved") {
      store2.pendingApprovals = store2.pendingApprovals.filter((a) => a.id !== ev.approvalId);
    } else {
      return false;
    }
    if (ev.view) store2.mergeSessionView(ev.view);
    store2.scheduleNotify();
    return true;
  }
  __name(handleRuntimeEvent, "handleRuntimeEvent");

  // packages/dsh-plugin-agent-mesh/ui/src/runtime.ts
  var React;
  var reactReady = false;
  var hostMarkdownText = null;
  function isReactComponentType(value) {
    return typeof value === "function" || typeof value === "object" && value !== null && "$$typeof" in value;
  }
  __name(isReactComponentType, "isReactComponentType");
  function setHostMarkdownText(value) {
    hostMarkdownText = isReactComponentType(value) ? value : null;
  }
  __name(setHostMarkdownText, "setHostMarkdownText");
  function getHostMarkdownText() {
    return hostMarkdownText;
  }
  __name(getHostMarkdownText, "getHostMarkdownText");
  function setReact(value) {
    React = value;
    reactReady = true;
  }
  __name(setReact, "setReact");
  function getReact() {
    if (!reactReady) {
      throw new Error("[agent-mesh] React used before setReact(); the host factory must run first");
    }
    return React;
  }
  __name(getReact, "getReact");
  var h = /* @__PURE__ */ __name(((type, props, ...children) => getReact().createElement(type, props, ...children)), "h");
  var memoComponent = /* @__PURE__ */ __name((fn) => {
    const runtime = getReact();
    return typeof runtime.memo === "function" ? runtime.memo(fn) : fn;
  }, "memoComponent");

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/DeepSeek.png
  var DeepSeek_default = "data:image/png;base64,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";

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/Claude.png
  var Claude_default = "data:image/png;base64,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";

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/Qoder.png
  var Qoder_default = "data:image/png;base64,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";

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/Codex.png
  var Codex_default = "data:image/png;base64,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";

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/Antigravity.png
  var Antigravity_default = "data:image/png;base64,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";

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/MiniMax.png
  var MiniMax_default = "data:image/png;base64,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";

  // packages/dsh-plugin-agent-mesh/ui/src/portraits/variants.ts
  var portraits = new Map(Object.entries({ deepseek: DeepSeek_default, claude: Claude_default, qoder: Qoder_default, codex: Codex_default, antigravity: Antigravity_default, minimax: MiniMax_default }));

  // packages/dsh-plugin-agent-mesh/ui/src/marks.ts
  function pixelMascotUrl(adapterId) {
    const id = adapterId === "dsh" || adapterId === "dsh-native" ? "deepseek" : adapterId;
    return portraits.get(id);
  }
  __name(pixelMascotUrl, "pixelMascotUrl");
  function AgentFace(props) {
    const size = props.size || 20;
    const src = pixelMascotUrl(props.adapterId);
    if (!src) {
      return h(
        "span",
        { className: "am-logo-fallback", style: { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.6)) } },
        String(props.adapterId || "?").slice(0, 1).toUpperCase()
      );
    }
    return h("img", {
      className: `am-mascot${props.className ? ` ${props.className}` : ""}`,
      "data-portrait": props.adapterId,
      title: props.title || displayAdapterName(props.adapterId),
      src,
      alt: "",
      draggable: false,
      width: size,
      height: size
    });
  }
  __name(AgentFace, "AgentFace");
  function AgentLogo(props) {
    return AgentFace({ ...props, size: props.size || 16 });
  }
  __name(AgentLogo, "AgentLogo");
  function SwarmIcon() {
    return h(
      "svg",
      { width: 16, height: 16, viewBox: "0 0 16 16", fill: "currentColor", "aria-hidden": true },
      h("path", { d: "M8 3 3 12.5h10Z", fill: "none", stroke: "currentColor", strokeWidth: 1.5 }),
      h("circle", { cx: 8, cy: 3, r: 2.3 }),
      h("circle", { cx: 3, cy: 12.5, r: 2.3 }),
      h("circle", { cx: 13, cy: 12.5, r: 2.3 })
    );
  }
  __name(SwarmIcon, "SwarmIcon");
  function AgentMeshNavIcon(props) {
    const size = props.size || 16;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("path", { d: "M2.5 11.5v-7M3.56 4.06 8 8.5l4.44-4.44M13.5 4.5v7" }),
      h("circle", { cx: 2.5, cy: 3, r: 1.5 }),
      h("circle", { cx: 13.5, cy: 3, r: 1.5 }),
      h("circle", { cx: 2.5, cy: 13, r: 1.5 }),
      h("circle", { cx: 13.5, cy: 13, r: 1.5 }),
      h("circle", { cx: 8, cy: 8.5, r: 2, fill: "currentColor", stroke: "none" })
    );
  }
  __name(AgentMeshNavIcon, "AgentMeshNavIcon");
  function displayAdapterName(id, title) {
    if (id === "qoder") return "Qoder CLI";
    if (id === "antigravity") return "Antigravity";
    if (id === "dsh") return "DeepSeek Harness";
    if (id === "codex") return "Codex";
    if (id === "claude") return "Claude Code";
    if (id === "minimax") return "MiniMax Code";
    return title || id;
  }
  __name(displayAdapterName, "displayAdapterName");
  function FolderIcon(props) {
    const size = props && props.size || 14;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("path", { d: "M2.2 4.4c0-.66.54-1.2 1.2-1.2h3l1.3 1.4h4.9c.66 0 1.2.54 1.2 1.2v5.8c0 .66-.54 1.2-1.2 1.2H3.4c-.66 0-1.2-.54-1.2-1.2V4.4Z" })
    );
  }
  __name(FolderIcon, "FolderIcon");
  function BranchIcon(props) {
    const size = props && props.size || 14;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("circle", { cx: 4.5, cy: 3.5, r: 1.5 }),
      h("circle", { cx: 4.5, cy: 12.5, r: 1.5 }),
      h("circle", { cx: 11.5, cy: 5.5, r: 1.5 }),
      h("path", { d: "M4.5 5v6M11.5 7c0 2.2-1.8 3.5-7 3.5" })
    );
  }
  __name(BranchIcon, "BranchIcon");
  function ShieldIcon(props) {
    const size = props && props.size || 14;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("path", { d: "M8 2.2 12.8 4v3.8c0 2.8-1.9 4.9-4.8 6-2.9-1.1-4.8-3.2-4.8-6V4L8 2.2Z" })
    );
  }
  __name(ShieldIcon, "ShieldIcon");
  function SendIcon(props) {
    const size = props && props.size || 16;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        "aria-hidden": true
      },
      h("path", {
        d: "M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z",
        fill: "currentColor"
      })
    );
  }
  __name(SendIcon, "SendIcon");
  function StopIcon(props) {
    const size = props && props.size || 16;
    return h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        "aria-hidden": true
      },
      h("rect", {
        x: 3,
        y: 3,
        width: 10,
        height: 10,
        rx: 3,
        fill: "currentColor"
      })
    );
  }
  __name(StopIcon, "StopIcon");
  function SendSpinnerIcon(props) {
    const size = props && props.size || 16;
    return h(
      "svg",
      {
        className: "am-send-spinner",
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        "aria-hidden": true
      },
      h("circle", {
        cx: 8,
        cy: 8,
        r: 6,
        fill: "none",
        stroke: "currentColor",
        strokeOpacity: 0.35,
        strokeWidth: 2
      }),
      h("path", {
        d: "M8 2a6 6 0 0 1 6 6",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round"
      })
    );
  }
  __name(SendSpinnerIcon, "SendSpinnerIcon");

  // packages/dsh-plugin-agent-mesh/ui/src/skill-catalog-state.ts
  var CATALOG_RETRY_MS = 6e4;
  var CONFIDENCE_RANK = {
    confirmed: 0,
    expected: 1,
    "scan-only": 2
  };
  var SCOPE_RANK = { project: 0, global: 1 };
  var catalogByKey = /* @__PURE__ */ new Map();
  var loadingKeys = /* @__PURE__ */ new Set();
  var attemptedAt = /* @__PURE__ */ new Map();
  var notifyCatalogChanged = null;
  function bindSkillCatalogNotifier(fn) {
    notifyCatalogChanged = fn;
  }
  __name(bindSkillCatalogNotifier, "bindSkillCatalogNotifier");
  function normalizeCatalogCwd(cwd) {
    const raw = String(cwd || "").trim();
    if (!raw) return "";
    const slashed = raw.replace(/\//g, "\\");
    const drive = /^[A-Za-z]:\\/.exec(slashed);
    const head = drive ? `${drive[0][0].toUpperCase()}:\\` : "";
    const parts = [];
    for (const part of slashed.slice(head.length).split("\\")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        parts.pop();
        continue;
      }
      parts.push(part);
    }
    const joined = parts.join("\\");
    if (head) return `${head}${joined}`;
    return slashed.startsWith("\\") ? `\\${joined}` : joined;
  }
  __name(normalizeCatalogCwd, "normalizeCatalogCwd");
  function skillCatalogKey(adapterId, cwd) {
    return `${adapterId}@${normalizeCatalogCwd(cwd)}`;
  }
  __name(skillCatalogKey, "skillCatalogKey");
  function readSkillCatalog(adapterId, cwd) {
    const normalizedCwd = normalizeCatalogCwd(cwd);
    if (!adapterId || !normalizedCwd) return null;
    return catalogByKey.get(skillCatalogKey(adapterId, normalizedCwd)) || null;
  }
  __name(readSkillCatalog, "readSkillCatalog");
  function catalogUrl(adapterId, cwd) {
    const params = new URLSearchParams({ adapterId, cwd });
    return `/agent-mesh/api/skills/catalog?${params.toString()}`;
  }
  __name(catalogUrl, "catalogUrl");
  async function ensureSkillCatalog(adapterId, cwd) {
    const normalizedCwd = normalizeCatalogCwd(cwd);
    if (!adapterId || !normalizedCwd) return null;
    const key = skillCatalogKey(adapterId, normalizedCwd);
    const cached = catalogByKey.get(key);
    if (cached && cached.updatedAt !== null) return cached;
    if (loadingKeys.has(key)) return cached ?? null;
    const attempted = attemptedAt.get(key) || 0;
    if (attempted > 0 && Date.now() - attempted < CATALOG_RETRY_MS) return cached ?? null;
    loadingKeys.add(key);
    attemptedAt.set(key, Date.now());
    try {
      const entry = await apiJson(catalogUrl(adapterId, normalizedCwd));
      catalogByKey.set(key, entry);
      notifyCatalogChanged?.();
      return entry;
    } catch (error) {
      console.warn("[agent-mesh] skill catalog unavailable:", error);
      return null;
    } finally {
      loadingKeys.delete(key);
    }
  }
  __name(ensureSkillCatalog, "ensureSkillCatalog");
  async function refreshSkillCatalog(adapterId, cwd, options = {}) {
    const normalizedCwd = normalizeCatalogCwd(cwd);
    if (!adapterId || !normalizedCwd) return null;
    const key = skillCatalogKey(adapterId, normalizedCwd);
    loadingKeys.add(key);
    try {
      await apiJson("/agent-mesh/api/skills/catalog/refresh", {
        method: "POST",
        body: JSON.stringify({
          adapterId,
          cwd: normalizedCwd,
          probe: options.probe !== false
        })
      });
      const entry = await apiJson(catalogUrl(adapterId, normalizedCwd));
      catalogByKey.set(key, entry);
      attemptedAt.delete(key);
      notifyCatalogChanged?.();
      return entry;
    } catch (error) {
      console.warn("[agent-mesh] skill catalog refresh failed:", error);
      return null;
    } finally {
      loadingKeys.delete(key);
    }
  }
  __name(refreshSkillCatalog, "refreshSkillCatalog");
  function useSkillCatalog(adapterId, cwd) {
    React.useEffect(() => {
      if (!adapterId || !cwd) return;
      void ensureSkillCatalog(adapterId, cwd);
    }, [adapterId, cwd]);
    return readSkillCatalog(adapterId, cwd);
  }
  __name(useSkillCatalog, "useSkillCatalog");
  function stripSkillPrefix(rawName) {
    return String(rawName || "").replace(/^[\s$/]+/, "").trim();
  }
  __name(stripSkillPrefix, "stripSkillPrefix");
  function commandLabel(item) {
    const display = String(item.displayName || "") || stripSkillPrefix(String(item.rawName || ""));
    return display || `/${item.name}`;
  }
  __name(commandLabel, "commandLabel");
  function commandInsertText(item) {
    const text = skillInvokeText(String(item.rawName || "")) || `/${item.name}`;
    return `${text} `;
  }
  __name(commandInsertText, "commandInsertText");
  function skillInvokeText(rawName) {
    const raw = String(rawName || "").trim();
    if (!raw) return "";
    return /^[$/]/.test(raw) ? raw : `/${raw}`;
  }
  __name(skillInvokeText, "skillInvokeText");
  function matchCommandItems(items, query) {
    const needle = String(query || "").toLowerCase();
    if (!needle) return items.slice();
    return items.filter((item) => {
      const names = [item.displayName, item.rawName, item.name].filter(
        (value) => typeof value === "string" && value.length > 0
      );
      return names.some((name) => {
        const lower = name.toLowerCase();
        return lower.startsWith(needle) || stripSkillPrefix(name).toLowerCase().startsWith(needle);
      });
    });
  }
  __name(matchCommandItems, "matchCommandItems");
  function commandRank(item) {
    const confidence = item.confidence ? CONFIDENCE_RANK[item.confidence] ?? 3 : 3;
    const scope = item.originScope ? SCOPE_RANK[item.originScope] ?? 0 : 0;
    return confidence * 10 + scope;
  }
  __name(commandRank, "commandRank");
  function sortCommandItems(items) {
    return items.slice().sort((a, b) => commandRank(a) - commandRank(b) || commandLabel(a).localeCompare(commandLabel(b)));
  }
  __name(sortCommandItems, "sortCommandItems");
  function catalogCommandItem(skill, advertisesCommands) {
    const rawName = String(skill.rawName || "");
    return {
      name: rawName,
      rawName,
      displayName: String(skill.displayName || "") || stripSkillPrefix(rawName),
      description: skill.description || "",
      ...skill.inputHint ? { inputHint: skill.inputHint } : {},
      ...skill.kind ? { kind: skill.kind } : {},
      source: "catalog",
      // A CLI that never advertises commands cannot confirm anything; a server bug must not paint
      // a scan-only find as a confirmed skill.
      confidence: advertisesCommands ? skill.confidence : "scan-only",
      originScope: skill.originScope
    };
  }
  __name(catalogCommandItem, "catalogCommandItem");
  function sessionCommandItem(command) {
    const rawName = String(command.name || "");
    const inputHint = command.input?.hint ? String(command.input.hint).trim() : "";
    return {
      ...command,
      name: rawName,
      rawName,
      displayName: stripSkillPrefix(rawName),
      ...inputHint ? { inputHint } : {},
      ...rawName.startsWith("$") ? { kind: "skill" } : {},
      source: "session"
    };
  }
  __name(sessionCommandItem, "sessionCommandItem");
  function filterCommandsBySigil(items, sigil) {
    if (sigil === "/") return items.slice();
    const nonPlugin = items.filter((item) => item.source !== "plugin");
    const taggedSkills = nonPlugin.filter(
      (item) => String(item.rawName || "").startsWith("$") || item.kind === "skill" || Boolean(item.originScope)
    );
    return taggedSkills.length > 0 ? taggedSkills : nonPlugin;
  }
  __name(filterCommandsBySigil, "filterCommandsBySigil");
  function skillComposerCommands(entry, sessionCommands) {
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    const advertisesCommands = entry?.advertisesCommands !== false;
    for (const skill of entry && Array.isArray(entry.skills) ? entry.skills : []) {
      const item = catalogCommandItem(skill, advertisesCommands);
      const key = String(item.rawName || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
    const merged = sortCommandItems(items);
    for (const command of sessionCommands || []) {
      const key = String(command.name || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(sessionCommandItem(command));
    }
    return merged;
  }
  __name(skillComposerCommands, "skillComposerCommands");
  var SKILL_CONFIDENCE_LABELS = {
    get confirmed() {
      return tr("skills.confidenceConfirmed");
    },
    get expected() {
      return tr("skills.confidenceExpected");
    },
    get "scan-only"() {
      return tr("skills.confidenceScanOnly");
    }
  };
  var SKILL_SCOPE_LABELS = {
    get global() {
      return tr("skills.scopeGlobal");
    },
    get project() {
      return tr("skills.scopeProject");
    }
  };
  var CONFIDENCE_TONES = {
    confirmed: { color: "#15803d", border: "rgba(34,197,94,.45)", background: "rgba(34,197,94,.12)" },
    expected: { color: "#b45309", border: "rgba(245,158,11,.50)", background: "rgba(245,158,11,.12)" },
    "scan-only": { color: "#6b7280", border: "rgba(128,128,128,.34)", background: "transparent" }
  };
  function skillTagStyle(confidence) {
    const tone = CONFIDENCE_TONES[confidence] || CONFIDENCE_TONES["scan-only"];
    return {
      marginLeft: "6px",
      padding: "0 5px",
      borderRadius: "999px",
      border: `0.5px solid ${tone.border}`,
      background: tone.background,
      color: tone.color,
      fontSize: "var(--am-text-xs)",
      fontWeight: "600",
      lineHeight: "16px",
      flex: "none"
    };
  }
  __name(skillTagStyle, "skillTagStyle");
  var SKILL_SCOPE_STYLE = {
    marginLeft: "4px",
    fontSize: "var(--am-text-xs)",
    color: "var(--dsw-alias-label-tertiary,#6b7280)",
    flex: "none"
  };
  var STATUS_ROW_STYLE = {
    display: "flex",
    alignItems: "center",
    gap: "8px"
  };
  var REFRESH_STYLE = {
    marginLeft: "auto",
    fontSize: "var(--am-text-xs)"
  };
  function skillCatalogStatusNode(adapterId, cwd) {
    const entry = readSkillCatalog(adapterId, cwd);
    if (!entry) return null;
    const count2 = Array.isArray(entry.skills) ? entry.skills.length : 0;
    if (entry.updatedAt === null) {
      return h(
        "div",
        { className: "am-pop-empty", style: STATUS_ROW_STYLE },
        h("span", null, tr("skills.catalogNotCollected")),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            style: REFRESH_STYLE,
            onClick: /* @__PURE__ */ __name(() => void refreshSkillCatalog(adapterId, cwd), "onClick")
          },
          tr("common.refresh")
        )
      );
    }
    if (entry.advertisesCommands === false) {
      return h(
        "div",
        { className: "am-pop-empty", style: STATUS_ROW_STYLE },
        tr("skills.catalogScanOnly", { count: count2 })
      );
    }
    if (count2 === 0) {
      return h("div", { className: "am-pop-empty", style: STATUS_ROW_STYLE }, tr("skills.catalogConfirmedEmpty"));
    }
    return null;
  }
  __name(skillCatalogStatusNode, "skillCatalogStatusNode");

  // packages/dsh-plugin-agent-mesh/ui/src/quota-state.ts
  var refreshingQuotaIds = /* @__PURE__ */ new Set();
  var refreshingAllQuotas = false;
  var boundStore = null;
  function bindQuotaStore(target) {
    boundStore = target;
  }
  __name(bindQuotaStore, "bindQuotaStore");
  function handleQuotaSseEvent(ev, target) {
    if (ev.type !== "quota_updated" || !ev.adapterId || !ev.quota) return false;
    target.adapters = target.adapters.map(
      (a) => a.id === ev.adapterId ? { ...a, quota: ev.quota } : a
    );
    target.scheduleNotify();
    return true;
  }
  __name(handleQuotaSseEvent, "handleQuotaSseEvent");
  function isQuotaRefreshing(adapterId) {
    return refreshingQuotaIds.has(adapterId);
  }
  __name(isQuotaRefreshing, "isQuotaRefreshing");
  function isAnyQuotaRefreshing() {
    return refreshingAllQuotas || refreshingQuotaIds.size > 0;
  }
  __name(isAnyQuotaRefreshing, "isAnyQuotaRefreshing");
  function canRefreshAdapterQuota(adapter) {
    const cfg = boundStore?.settings?.adapters?.[adapter.id];
    const isEnabled = cfg?.enabled !== void 0 ? Boolean(cfg.enabled) : adapter.enabled !== false;
    return adapter.found && isEnabled && adapter.quotaSupport !== "unsupported";
  }
  __name(canRefreshAdapterQuota, "canRefreshAdapterQuota");
  async function refreshAdapterQuota(adapterId) {
    if (!adapterId || refreshingQuotaIds.has(adapterId) || refreshingAllQuotas) return null;
    refreshingQuotaIds.add(adapterId);
    boundStore?.notify();
    try {
      const res = await apiJson(
        `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/quota/refresh`,
        {
          method: "POST",
          body: JSON.stringify({})
        }
      );
      if (boundStore) {
        if (Array.isArray(res.adapters)) {
          boundStore.applySnapshot({ adapters: res.adapters });
        } else if (res.quota) {
          boundStore.adapters = boundStore.adapters.map(
            (a) => a.id === adapterId ? { ...a, quota: res.quota } : a
          );
          boundStore.notify();
        }
      }
      boundStore?.clearErrors(tr("quota.sourceRefresh"));
      return res.quota ?? null;
    } catch (error) {
      boundStore?.reportError(tr("quota.sourceRefresh"), error, { retry: /* @__PURE__ */ __name(() => refreshAdapterQuota(adapterId), "retry") });
      return null;
    } finally {
      refreshingQuotaIds.delete(adapterId);
      boundStore?.notify();
    }
  }
  __name(refreshAdapterQuota, "refreshAdapterQuota");
  async function refreshAllAdapterQuotas() {
    if (refreshingAllQuotas) return;
    refreshingAllQuotas = true;
    const targetIds = (boundStore?.adapters || []).filter((adapter) => canRefreshAdapterQuota(adapter)).map((adapter) => adapter.id);
    for (const id of targetIds) refreshingQuotaIds.add(id);
    boundStore?.notify();
    try {
      const res = await apiJson(
        "/agent-mesh/api/adapters/quota/refresh",
        {
          method: "POST",
          body: JSON.stringify({})
        }
      );
      if (boundStore && Array.isArray(res.adapters)) {
        boundStore.applySnapshot({ adapters: res.adapters });
      }
      boundStore?.clearErrors(tr("quota.sourceRefreshAll"));
    } catch (error) {
      boundStore?.reportError(tr("quota.sourceRefreshAll"), error, { retry: /* @__PURE__ */ __name(() => refreshAllAdapterQuotas(), "retry") });
    } finally {
      refreshingAllQuotas = false;
      for (const id of targetIds) refreshingQuotaIds.delete(id);
      boundStore?.notify();
    }
  }
  __name(refreshAllAdapterQuotas, "refreshAllAdapterQuotas");
  function quotaTone(remainingPercent) {
    if (remainingPercent <= 0) return "err";
    if (remainingPercent <= 20) return "warn";
    return "ok";
  }
  __name(quotaTone, "quotaTone");
  var WEEK_TOKEN = "weekly";
  function compactWindowToken(bucket) {
    if (bucket.window === "5h" || /5\s*小时|five\s*hour/i.test(bucket.label)) return "5h";
    if (bucket.window === "weekly" || /周|weekly/i.test(bucket.label)) return WEEK_TOKEN;
    return bucket.label.trim() || bucket.window || tr("quota.windowGeneric");
  }
  __name(compactWindowToken, "compactWindowToken");
  function compactGroupPrefix(groupName) {
    if (/gemini/i.test(groupName)) return "Gemini";
    if (/claude/i.test(groupName) && /gpt/i.test(groupName)) return "Claude/GPT";
    return groupName.trim();
  }
  __name(compactGroupPrefix, "compactGroupPrefix");
  function formatCompactBucketLabel(groupName, bucket, multiGroup) {
    const token = compactWindowToken(bucket);
    const win = token === WEEK_TOKEN ? tr("quota.weekShort") : token;
    if (!multiGroup) {
      return token === "5h" || token === WEEK_TOKEN ? tr("quota.windowLabel", { win }) : win;
    }
    const prefix = compactGroupPrefix(groupName);
    return prefix ? `${prefix} · ${win}` : win;
  }
  __name(formatCompactBucketLabel, "formatCompactBucketLabel");
  function formatQuotaResetCountdown(resetAt, nowMs = Date.now()) {
    if (!resetAt) return "";
    const targetMs = Date.parse(resetAt);
    if (!Number.isFinite(targetMs)) return "";
    const diffMs = targetMs - nowMs;
    if (diffMs <= 6e4) return tr("quota.resetSoon");
    const totalMins = Math.floor(diffMs / 6e4);
    const days = Math.floor(totalMins / (60 * 24));
    const hours = Math.floor(totalMins % (60 * 24) / 60);
    const mins = totalMins % 60;
    if (days > 0) {
      return hours > 0 ? tr("quota.resetInDaysHours", { days, hours }) : tr("quota.resetInDays", { days });
    }
    if (hours > 0) {
      return mins > 0 ? tr("quota.resetInHoursMins", { hours, mins }) : tr("quota.resetInHours", { hours });
    }
    return tr("quota.resetInMins", { mins });
  }
  __name(formatQuotaResetCountdown, "formatQuotaResetCountdown");
  function formatQuotaFetchedAgo(fetchedAt, nowMs = Date.now()) {
    if (!fetchedAt) return "";
    const ms = Date.parse(fetchedAt);
    if (!Number.isFinite(ms)) return "";
    const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1e3));
    if (diffSec < 60) return tr("quota.justNow");
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return tr("quota.minsAgo", { mins });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return tr("quota.hoursAgo", { hours });
    const days = Math.floor(hours / 24);
    return tr("quota.daysAgo", { days });
  }
  __name(formatQuotaFetchedAgo, "formatQuotaFetchedAgo");

  // packages/dsh-plugin-agent-mesh/ui/src/stream-reveal.ts
  var DEFAULT_OPTIONS = {
    catchupMs: 180,
    velocityTauMs: 90,
    minCps: 26,
    maxCps: 260,
    burstBacklog: 60,
    burstCps: 520,
    snapBacklog: 1200,
    maxFrameMs: 64,
    reducedMotion: false
  };
  var FIRST_FRAME_MS = 1e3 / 60;
  var EXTENDING_MARK = /\p{M}/u;
  var REGIONAL_INDICATOR_START = 127462;
  var REGIONAL_INDICATOR_END = 127487;
  var ZWJ = 8205;
  function codePointSize(cp) {
    return cp > 65535 ? 2 : 1;
  }
  __name(codePointSize, "codePointSize");
  function isRegionalIndicator(cp) {
    return cp >= REGIONAL_INDICATOR_START && cp <= REGIONAL_INDICATOR_END;
  }
  __name(isRegionalIndicator, "isRegionalIndicator");
  function isExtendingCodePoint(cp) {
    if (cp === ZWJ) return true;
    if (cp >= 127995 && cp <= 127999) return true;
    if (cp >= 917536 && cp <= 917631) return true;
    return EXTENDING_MARK.test(String.fromCodePoint(cp));
  }
  __name(isExtendingCodePoint, "isExtendingCodePoint");
  function codePointBefore(text, index) {
    const low = text.charCodeAt(index - 1);
    if (low >= 56320 && low <= 57343 && index >= 2) {
      const high = text.charCodeAt(index - 2);
      if (high >= 55296 && high <= 56319) {
        return (high - 55296) * 1024 + (low - 56320) + 65536;
      }
    }
    return low;
  }
  __name(codePointBefore, "codePointBefore");
  function regionalIndicatorsBefore(text, index) {
    let count2 = 0;
    let cursor = index;
    while (cursor >= 2) {
      const pairStart = text.charCodeAt(cursor - 2);
      const pairEnd = text.charCodeAt(cursor - 1);
      if (pairStart < 55296 || pairStart > 56319 || pairEnd < 56320 || pairEnd > 57343) break;
      const cp = (pairStart - 55296) * 1024 + (pairEnd - 56320) + 65536;
      if (!isRegionalIndicator(cp)) break;
      count2 += 1;
      cursor -= 2;
    }
    return count2;
  }
  __name(regionalIndicatorsBefore, "regionalIndicatorsBefore");
  function safeRevealIndex(text, index) {
    const limit = text.length;
    let cursor = Math.max(0, Math.min(index, limit));
    while (cursor > 0 && cursor < limit) {
      const previousCode = text.charCodeAt(cursor - 1);
      if (previousCode >= 55296 && previousCode <= 56319) {
        cursor += 1;
        continue;
      }
      if (previousCode === ZWJ) {
        cursor += codePointSize(text.codePointAt(cursor));
        continue;
      }
      const nextCodePoint = text.codePointAt(cursor);
      if (isExtendingCodePoint(nextCodePoint)) {
        cursor += codePointSize(nextCodePoint);
        continue;
      }
      const previousCodePoint = codePointBefore(text, cursor);
      if (isRegionalIndicator(previousCodePoint) && isRegionalIndicator(nextCodePoint) && regionalIndicatorsBefore(text, cursor) % 2 === 1) {
        cursor += codePointSize(nextCodePoint);
        continue;
      }
      break;
    }
    return cursor;
  }
  __name(safeRevealIndex, "safeRevealIndex");
  function resolveOptions(options) {
    if (!options) return DEFAULT_OPTIONS;
    return {
      catchupMs: options.catchupMs ?? DEFAULT_OPTIONS.catchupMs,
      velocityTauMs: options.velocityTauMs ?? DEFAULT_OPTIONS.velocityTauMs,
      minCps: options.minCps ?? DEFAULT_OPTIONS.minCps,
      maxCps: options.maxCps ?? DEFAULT_OPTIONS.maxCps,
      burstBacklog: options.burstBacklog ?? DEFAULT_OPTIONS.burstBacklog,
      burstCps: options.burstCps ?? DEFAULT_OPTIONS.burstCps,
      snapBacklog: options.snapBacklog ?? DEFAULT_OPTIONS.snapBacklog,
      maxFrameMs: options.maxFrameMs ?? DEFAULT_OPTIONS.maxFrameMs,
      reducedMotion: options.reducedMotion ?? DEFAULT_OPTIONS.reducedMotion
    };
  }
  __name(resolveOptions, "resolveOptions");
  function createRevealModel(text = "") {
    const target = String(text ?? "");
    return { target, shown: target.length, velocity: 0, carry: 0, lastTickAt: 0 };
  }
  __name(createRevealModel, "createRevealModel");
  function revealPush(model, text) {
    const target = String(text ?? "");
    if (target === model.target) return;
    if (!target.startsWith(model.target)) {
      model.target = target;
      model.shown = target.length;
      model.velocity = 0;
      model.carry = 0;
      return;
    }
    model.target = target;
  }
  __name(revealPush, "revealPush");
  function revealBacklog(model) {
    return Math.max(0, model.target.length - model.shown);
  }
  __name(revealBacklog, "revealBacklog");
  function revealText(model) {
    return model.target.slice(0, model.shown);
  }
  __name(revealText, "revealText");
  function revealAdvance(model, now, options) {
    const resolved = resolveOptions(options);
    const backlog = revealBacklog(model);
    if (backlog === 0) {
      model.velocity = 0;
      model.carry = 0;
      model.lastTickAt = now;
      return 0;
    }
    const frameMs = model.lastTickAt === 0 ? FIRST_FRAME_MS : now - model.lastTickAt;
    model.lastTickAt = now;
    if (resolved.reducedMotion || backlog >= resolved.snapBacklog) {
      const reveal = model.target.length - model.shown;
      model.shown = model.target.length;
      model.velocity = 0;
      model.carry = 0;
      return reveal;
    }
    const dt = Math.max(0, Math.min(frameMs, resolved.maxFrameMs));
    if (dt <= 0) return 0;
    const backlogPerSecond = backlog / resolved.catchupMs * 1e3;
    const ceiling = backlog >= resolved.burstBacklog ? resolved.burstCps : resolved.maxCps;
    const targetVelocity = Math.max(resolved.minCps, Math.min(ceiling, backlogPerSecond));
    model.velocity += (targetVelocity - model.velocity) * (1 - Math.exp(-dt / resolved.velocityTauMs));
    model.carry += model.velocity * dt / 1e3;
    const whole = Math.floor(model.carry);
    if (whole <= 0) {
      if (backlog >= 2) {
        model.carry = 0;
        const next2 = safeRevealIndex(model.target, model.shown + 1);
        const advanced2 = next2 - model.shown;
        model.shown = next2;
        return advanced2;
      }
      return 0;
    }
    model.carry -= whole;
    const next = safeRevealIndex(model.target, Math.min(model.target.length, model.shown + whole));
    const advanced = next - model.shown;
    model.shown = next;
    return advanced;
  }
  __name(revealAdvance, "revealAdvance");
  var revealEntries = /* @__PURE__ */ new Map();
  var frameRequest = null;
  var lastFrameNow = 0;
  var MAX_REVEAL_ENTRIES = 256;
  function prefersReducedMotion() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  }
  __name(prefersReducedMotion, "prefersReducedMotion");
  function pageHidden() {
    return typeof document !== "undefined" && document.hidden === true;
  }
  __name(pageHidden, "pageHidden");
  function entryFor(scope) {
    const existing = revealEntries.get(scope);
    if (existing) return existing;
    if (revealEntries.size >= MAX_REVEAL_ENTRIES) {
      for (const [key, entry] of revealEntries) {
        if (entry.subscribers.size > 0) continue;
        revealEntries.delete(key);
        if (revealEntries.size < MAX_REVEAL_ENTRIES) break;
      }
    }
    const created = { model: createRevealModel(""), subscribers: /* @__PURE__ */ new Set() };
    revealEntries.set(scope, created);
    return created;
  }
  __name(entryFor, "entryFor");
  function settle(entry) {
    entry.model.shown = entry.model.target.length;
    entry.model.velocity = 0;
    entry.model.carry = 0;
  }
  __name(settle, "settle");
  function hasWatchedBacklog(entry) {
    return entry.subscribers.size > 0 && revealBacklog(entry.model) > 0;
  }
  __name(hasWatchedBacklog, "hasWatchedBacklog");
  function scheduleRevealFrame() {
    if (frameRequest !== null) return;
    if (typeof requestAnimationFrame !== "function") return;
    frameRequest = requestAnimationFrame((now) => {
      frameRequest = null;
      tickStreamReveal(now);
    });
  }
  __name(scheduleRevealFrame, "scheduleRevealFrame");
  function tickStreamReveal(now = Date.now()) {
    const frameNow = now <= lastFrameNow ? lastFrameNow + FIRST_FRAME_MS : now;
    lastFrameNow = frameNow;
    for (const entry of revealEntries.values()) {
      if (!hasWatchedBacklog(entry)) continue;
      const advanced = revealAdvance(entry.model, frameNow, {
        reducedMotion: prefersReducedMotion()
      });
      if (advanced === 0) continue;
      for (const listener of [...entry.subscribers]) listener();
    }
    if (typeof requestAnimationFrame === "function") {
      for (const entry of revealEntries.values()) {
        if (hasWatchedBacklog(entry)) {
          scheduleRevealFrame();
          return;
        }
      }
    }
  }
  __name(tickStreamReveal, "tickStreamReveal");
  function pushStreamText(scope, text) {
    if (!scope) return;
    const entry = entryFor(scope);
    const previous = entry.model.target;
    revealPush(entry.model, text);
    const replaced = !entry.model.target.startsWith(previous);
    if (replaced || entry.subscribers.size === 0 || prefersReducedMotion() || pageHidden()) {
      settle(entry);
      return;
    }
    if (revealBacklog(entry.model) >= DEFAULT_OPTIONS.snapBacklog) {
      settle(entry);
      return;
    }
    scheduleRevealFrame();
  }
  __name(pushStreamText, "pushStreamText");
  function seedStreamText(scope, text) {
    if (!scope) return;
    const raw = String(text ?? "");
    const entry = entryFor(scope);
    if (raw === entry.model.target) return;
    if (!raw.startsWith(entry.model.target)) {
      entry.model = createRevealModel(raw);
      return;
    }
    entry.model.target = raw;
    if (entry.subscribers.size === 0) {
      settle(entry);
    } else if (hasWatchedBacklog(entry)) {
      scheduleRevealFrame();
    }
  }
  __name(seedStreamText, "seedStreamText");
  function readStreamText(scope) {
    const entry = revealEntries.get(scope);
    if (!entry) return "";
    return revealText(entry.model);
  }
  __name(readStreamText, "readStreamText");
  function streamBacklog(scope) {
    const entry = revealEntries.get(scope);
    return entry ? revealBacklog(entry.model) : 0;
  }
  __name(streamBacklog, "streamBacklog");
  function subscribeStream(scope, listener) {
    if (!scope) return () => void 0;
    const entry = entryFor(scope);
    entry.subscribers.add(listener);
    if (hasWatchedBacklog(entry)) scheduleRevealFrame();
    return () => {
      entry.subscribers.delete(listener);
      if (entry.subscribers.size === 0) {
        settle(entry);
      }
    };
  }
  __name(subscribeStream, "subscribeStream");
  function resetStreamReveal() {
    revealEntries.clear();
    lastFrameNow = 0;
    if (frameRequest !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frameRequest);
    }
    frameRequest = null;
  }
  __name(resetStreamReveal, "resetStreamReveal");
  var streamReveal = {
    create: createRevealModel,
    push: revealPush,
    advance: revealAdvance,
    text: revealText,
    backlog: revealBacklog,
    safeIndex: safeRevealIndex,
    tick: tickStreamReveal,
    pushText: pushStreamText,
    seed: seedStreamText,
    read: readStreamText,
    streamBacklog,
    subscribe: subscribeStream,
    reset: resetStreamReveal
  };

  // packages/dsh-plugin-agent-mesh/ui/src/session-rewind.ts
  function attachCursorToLatestUserMessage(messages, cursorId, capabilities) {
    if (!cursorId) return null;
    if (capabilities && capabilities.fork === void 0 && capabilities.rewind === void 0) {
      return null;
    }
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const entry = messages[index];
      if (entry.role !== "user") continue;
      if (entry.cursorId) return null;
      const next = messages.slice();
      next[index] = { ...entry, cursorId };
      return next;
    }
    return null;
  }
  __name(attachCursorToLatestUserMessage, "attachCursorToLatestUserMessage");
  function sliceMessagesBefore(messages, messageId) {
    const index = messages.findIndex((entry) => entry.id === messageId);
    if (index < 0) return { kept: messages, target: null };
    return {
      kept: messages.slice(0, index),
      target: messages[index] ?? null
    };
  }
  __name(sliceMessagesBefore, "sliceMessagesBefore");
  function sessionSupportsNativeSteering(sessionView, adapter) {
    const initMeta = sessionView?.session?.initMeta;
    const steering = initMeta?.steering;
    if (steering && typeof steering === "object" && steering.supported === true) {
      return true;
    }
    return Boolean(adapter?.capabilities?.features?.steering);
  }
  __name(sessionSupportsNativeSteering, "sessionSupportsNativeSteering");
  function sessionSupportsNativeFork(sessionView, adapter) {
    if (sessionView?.session?.agentCapabilities?.sessionCapabilities?.fork) return true;
    return Boolean(adapter?.capabilities?.features?.fork);
  }
  __name(sessionSupportsNativeFork, "sessionSupportsNativeFork");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-results.ts
  function catchUpSwarmReplies(live, saved) {
    const lastPrompt = /* @__PURE__ */ __name((messages) => {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "user") return i;
      }
      return -1;
    }, "lastPrompt");
    const here = lastPrompt(live);
    const there = lastPrompt(saved);
    if (there < 0) return live;
    if (here < 0) return catchUpSwarmReplies([...saved.slice(0, there + 1), ...live], saved);
    if (live[here].text !== saved[there].text) return live;
    const answers = saved.slice(there + 1).filter((m) => m.role === "assistant");
    const current = live.slice(here + 1).filter((m) => m.role === "assistant");
    const prefix = current.map((m) => m.text).join("");
    const complete = answers.map((m) => m.text).join("");
    if (!complete || !complete.startsWith(prefix)) return live;
    if (complete === prefix && !current.some((m) => m.streaming)) return live;
    const output = live.map((row2) => row2.streaming ? { ...row2, streaming: false } : row2);
    let seen = prefix.length;
    for (const answer of answers) {
      if (seen === 0) {
        output.push(answer);
      } else if (seen < answer.text.length) {
        const index = live.lastIndexOf(current[current.length - 1]);
        output[index] = { ...output[index], text: output[index].text + answer.text.slice(seen) };
      }
      seen = Math.max(0, seen - answer.text.length);
    }
    return output;
  }
  __name(catchUpSwarmReplies, "catchUpSwarmReplies");
  function withBoardResults(history, detail) {
    const board = detail.board;
    if (!history.length || !board.some((post) => post.kind === "result")) return history;
    const results = /* @__PURE__ */ new Map();
    const owners = /* @__PURE__ */ new Map();
    let prompt = -1;
    for (const post of board) {
      if (post.sender === null && (post.kind === "brief" || post.kind === "directive")) {
        prompt = post.seq;
        owners.set(post.seq, prompt);
        continue;
      }
      const key = post.replyToSeq ? owners.get(post.replyToSeq) : prompt;
      if (key === void 0 || key < 0) continue;
      owners.set(post.seq, key);
      if (post.kind === "result" && post.sender && post.body.trim()) {
        const group = results.get(key) ?? [];
        group.push(post);
        results.set(key, group);
      }
    }
    const output = history.slice();
    let end = history.length;
    for (let index = board.length - 1; index >= 0; index--) {
      const post = board[index];
      if (post.sender !== null || post.kind !== "brief" && post.kind !== "directive") continue;
      const question = post.body.split("\n\n<user_assigned_agents>")[0].trim();
      let start = end - 1;
      while (start >= 0 && (history[start].role !== "user" || history[start].text.trim() !== question)) start--;
      if (start < 0) continue;
      let next = start + 1;
      while (next < end && history[next].role !== "user") next++;
      const turn = history.slice(start + 1, next);
      if (!turn.some((m) => m.role === "assistant" && m.text.trim())) {
        const replies = results.get(post.seq) ?? [];
        output.splice(next, 0, ...replies.map((result) => ({
          id: `board:${detail.swarm.id}:${result.seq}`,
          role: "assistant",
          text: result.body,
          boardSource: {
            label: tr("swarm.boardResultLabel", { sender: result.sender, seq: result.seq }),
            adapterId: detail.members.find((member) => member.name === result.sender)?.adapterId
          }
        })));
      }
      end = start;
    }
    return output;
  }
  __name(withBoardResults, "withBoardResults");

  // packages/dsh-plugin-agent-mesh/ui/src/transcript-merge.ts
  function mergeMidTurnTranscript(saved, live) {
    const merged = saved.map((message) => ({ ...message }));
    const idIndex = /* @__PURE__ */ new Map();
    const toolIndex = /* @__PURE__ */ new Map();
    for (let i = 0; i < merged.length; i += 1) {
      const row2 = merged[i];
      if (row2.id) idIndex.set(row2.id, i);
      if (row2.role === "tool" && row2.toolCallId) toolIndex.set(row2.toolCallId, i);
    }
    for (const row2 of live) {
      const byId = row2.id ? idIndex.get(row2.id) : void 0;
      if (byId !== void 0) {
        merged[byId] = { ...merged[byId], ...row2 };
        continue;
      }
      const byTool = row2.role === "tool" && row2.toolCallId ? toolIndex.get(row2.toolCallId) : void 0;
      if (byTool !== void 0) {
        merged[byTool] = { ...merged[byTool], ...row2 };
        continue;
      }
      const nextIdx = merged.length;
      merged.push({ ...row2 });
      if (row2.id) idIndex.set(row2.id, nextIdx);
      if (row2.role === "tool" && row2.toolCallId) toolIndex.set(row2.toolCallId, nextIdx);
    }
    return merged;
  }
  __name(mergeMidTurnTranscript, "mergeMidTurnTranscript");

  // packages/dsh-plugin-agent-mesh/ui/src/transcript-loader.ts
  function version(binding) {
    return JSON.stringify([binding.adapterId, binding.acpSessionId, binding.updatedAt]);
  }
  __name(version, "version");
  var TranscriptLoader = class {
    static {
      __name(this, "TranscriptLoader");
    }
    loaded = /* @__PURE__ */ new Map();
    pending = /* @__PURE__ */ new Map();
    cancelPending() {
      this.pending.clear();
    }
    prune(bindings) {
      for (const id of this.loaded.keys()) if (!Object.hasOwn(bindings, id)) this.loaded.delete(id);
      for (const id of this.pending.keys()) if (!Object.hasOwn(bindings, id)) this.pending.delete(id);
    }
    ready(store2, id) {
      const binding = store2.bindings[id];
      return Boolean(binding && this.loaded.get(id) === version(binding));
    }
    load(store2, id) {
      const binding = store2.bindings[id];
      if (!binding) return Promise.resolve();
      const key = version(binding);
      const prev = this.pending.get(id);
      if (prev?.key === key) return prev.promise;
      if (this.loaded.get(id) === key) return Promise.resolve();
      const request = { key, promise: Promise.resolve() };
      this.pending.set(id, request);
      request.promise = this.requestRecord(store2, id, binding, () => this.pending.get(id) === request).finally(() => {
        if (this.pending.get(id) === request) this.pending.delete(id);
      });
      return request.promise;
    }
    async requestRecord(store2, id, binding, current) {
      try {
        const data = await apiJson(
          `/agent-mesh/api/bindings?id=${encodeURIComponent(id)}`
        );
        if (!current()) return;
        const latest = store2.bindings[id];
        if (!latest || latest.adapterId !== binding.adapterId || !store2.isExternal(id)) return;
        if (version(latest) !== version(binding)) {
          await this.load(store2, id);
          return;
        }
        const record = data.bindings?.[id];
        if (!record || !Array.isArray(record.messages) || record.adapterId !== binding.adapterId || record.acpSessionId !== binding.acpSessionId) return;
        const changed = mergeSavedTranscripts(store2, { [id]: record });
        this.loaded.set(id, version(binding));
        if (changed) {
          keepRowsVisible();
          store2.notify();
        }
      } catch (error) {
        console.warn("[agent-mesh] could not restore saved transcript:", error);
      }
    }
  };
  function mergeSavedTranscripts(target, records) {
    let restored = false;
    for (const [dshSessionId, record] of Object.entries(records)) {
      const adapterId = record?.adapterId;
      const messages = Array.isArray(record?.messages) ? record.messages : [];
      if (!dshSessionId || !adapterId || messages.length === 0) continue;
      const pair = `${dshSessionId}:${adapterId}`;
      const live = target.messagesByPair.get(pair);
      if (live?.length) {
        if (record.acpSessionId && record.acpSessionId === target.boundSessionByPair.get(pair) && target.findSwarmForSession(dshSessionId)?.coordinatorSessionId === record.acpSessionId) {
          const updated = catchUpSwarmReplies(live, messages);
          if (updated !== live) {
            target.messagesByPair.set(pair, updated);
            restored = true;
          }
        } else if (!live.some((m) => m.role === "user")) {
          target.messagesByPair.set(pair, mergeMidTurnTranscript(messages, live));
          restored = true;
        }
        continue;
      }
      target.messagesByPair.set(
        pair,
        messages.map((message) => ({ ...message }))
      );
      restored = true;
    }
    return restored;
  }
  __name(mergeSavedTranscripts, "mergeSavedTranscripts");

  // packages/dsh-plugin-agent-mesh/ui/src/turn-tool-events.ts
  var SYNTHETIC_PERMISSION_PREFIX = "perm:";
  var TERMINAL_TOOL_STATUSES = /* @__PURE__ */ new Set(["completed", "failed", "error"]);
  var PENDING_PREFIX_KEY = "chat.permissionPendingPrefix";
  function permissionPendingPrefix() {
    return tr(PENDING_PREFIX_KEY);
  }
  __name(permissionPendingPrefix, "permissionPendingPrefix");
  function pendingPrefixOf(text) {
    for (const lang of ["zh", "en"]) {
      const prefix = templateFor(lang, PENDING_PREFIX_KEY);
      if (prefix && text.startsWith(prefix)) return prefix;
    }
    return null;
  }
  __name(pendingPrefixOf, "pendingPrefixOf");
  function stripPermissionPrefix(text) {
    const prefix = pendingPrefixOf(text);
    return prefix ? text.slice(prefix.length) : text;
  }
  __name(stripPermissionPrefix, "stripPermissionPrefix");
  function classifyPermissionOutcome(outcome) {
    const raw = String(outcome || "").trim().toLowerCase();
    if (raw === "error") return "error";
    if (!raw || raw === "cancelled" || raw === "canceled" || raw === "abort" || raw === "aborted") {
      return "cancelled";
    }
    if (/(^|[_-])(reject|deny|denied|refuse|disallow|forbid|block)/.test(raw)) {
      return "rejected";
    }
    return "allowed";
  }
  __name(classifyPermissionOutcome, "classifyPermissionOutcome");
  function findLastToolIndex(list, toolCallId) {
    if (!toolCallId) return -1;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const row2 = list[i];
      if (row2.role === "tool" && row2.toolCallId === toolCallId) return i;
    }
    return -1;
  }
  __name(findLastToolIndex, "findLastToolIndex");
  function findLastPendingPermissionIndex(list) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const row2 = list[i];
      if (row2.role === "tool" && row2.status === "pending" && pendingPrefixOf(row2.text) !== null) {
        return i;
      }
    }
    return -1;
  }
  __name(findLastPendingPermissionIndex, "findLastPendingPermissionIndex");
  function isSyntheticPermissionId(toolCallId) {
    return Boolean(toolCallId && toolCallId.startsWith(SYNTHETIC_PERMISSION_PREFIX));
  }
  __name(isSyntheticPermissionId, "isSyntheticPermissionId");
  function isEvictableLowLevelMessage(row2) {
    if (row2.role === "thought") return true;
    if (row2.role === "tool") return Boolean(row2.toolCallId) || row2.kind !== "swarm_receipt";
    return false;
  }
  __name(isEvictableLowLevelMessage, "isEvictableLowLevelMessage");
  function trimTranscriptMessages(messages, maxItems) {
    if (maxItems <= 0) return [];
    if (messages.length <= maxItems) return messages;
    let excess = messages.length - maxItems;
    const kept = [];
    for (const item of messages) {
      if (excess > 0 && isEvictableLowLevelMessage(item)) {
        excess -= 1;
        continue;
      }
      kept.push(item);
    }
    return kept.length > maxItems ? kept.slice(kept.length - maxItems) : kept;
  }
  __name(trimTranscriptMessages, "trimTranscriptMessages");
  function appendRow(list, row2, maxItems) {
    const next = [...list, row2];
    return maxItems ? trimTranscriptMessages(next, maxItems) : next;
  }
  __name(appendRow, "appendRow");
  function applyToolTurnEvent(list, event, options) {
    if (event.type === "tool_call") {
      const idx = findLastToolIndex(list, event.toolCallId);
      if (idx >= 0) {
        const prev = list[idx];
        const nextStatus = event.status ?? prev.status;
        const keepPendingPrefix = prev.status === "pending" && pendingPrefixOf(prev.text) !== null && (!nextStatus || nextStatus === "pending");
        const rawTitle = event.title || stripPermissionPrefix(prev.text) || event.kind || tr("chat.toolCall");
        const nextText = keepPendingPrefix ? `${permissionPendingPrefix()}${rawTitle}` : rawTitle;
        const next = [...list];
        next[idx] = {
          ...prev,
          text: nextText,
          ...nextStatus ? { status: nextStatus } : {},
          ...event.kind || prev.kind ? { kind: event.kind || prev.kind } : {},
          ...event.content ? { content: event.content } : {}
        };
        return next;
      }
      const id = options.createId();
      return appendRow(
        list,
        {
          id,
          role: "tool",
          text: event.title || event.kind || tr("chat.toolCall"),
          toolCallId: event.toolCallId || `tool:${id}`,
          ...event.status ? { status: event.status } : {},
          ...event.kind ? { kind: event.kind } : {},
          ...event.content ? { content: event.content } : {}
        },
        options.maxItems
      );
    }
    if (event.type === "tool_update") {
      const idx = findLastToolIndex(list, event.toolCallId);
      if (idx >= 0) {
        const prev = list[idx];
        const nextStatus = event.status ?? prev.status;
        const nextText = event.title ? event.title : nextStatus && nextStatus !== "pending" ? stripPermissionPrefix(prev.text) : prev.text;
        const next = [...list];
        next[idx] = {
          ...prev,
          text: nextText,
          ...event.status ? { status: event.status } : {},
          ...event.content ? { content: event.content } : {}
        };
        return next;
      }
      if (!options.appendMissingUpdate) return null;
      const id = options.createId();
      return appendRow(
        list,
        {
          id,
          role: "tool",
          text: event.title || event.toolCallId || tr("chat.toolCall"),
          toolCallId: event.toolCallId || `tool:${id}`,
          ...event.status ? { status: event.status } : {},
          ...event.content ? { content: event.content } : {}
        },
        options.maxItems
      );
    }
    if (event.type === "permission_requested") {
      const idx = findLastToolIndex(list, event.toolCallId);
      if (idx >= 0) {
        const prev = list[idx];
        const prevBase = stripPermissionPrefix(prev.text);
        const baseTitle2 = prevBase && prevBase !== tr("chat.toolCall") ? prevBase : event.title || prevBase || event.kind || tr("chat.toolCall");
        const nextKind = prev.kind || event.kind;
        const next = [...list];
        next[idx] = {
          ...prev,
          text: `${permissionPendingPrefix()}${baseTitle2}`,
          status: "pending",
          ...nextKind ? { kind: nextKind } : {}
        };
        return next;
      }
      const id = options.createId();
      const toolCallId = event.toolCallId || `${SYNTHETIC_PERMISSION_PREFIX}${id}`;
      const baseTitle = event.title || event.kind || tr("chat.toolCall");
      return appendRow(
        list,
        {
          id,
          role: "tool",
          toolCallId,
          text: `${permissionPendingPrefix()}${baseTitle}`,
          status: "pending",
          kind: event.kind || "permission"
        },
        options.maxItems
      );
    }
    if (event.type === "permission_decided") {
      let idx = findLastToolIndex(list, event.toolCallId);
      if (idx < 0 && !event.toolCallId) {
        idx = findLastPendingPermissionIndex(list);
      }
      if (idx < 0) return null;
      const prev = list[idx];
      const baseTitle = stripPermissionPrefix(prev.text) || tr("chat.toolCall");
      const decision = classifyPermissionOutcome(event.outcome);
      const next = [...list];
      if (decision === "allowed") {
        const nextStatus = prev.status && TERMINAL_TOOL_STATUSES.has(prev.status) ? prev.status : isSyntheticPermissionId(prev.toolCallId) ? "completed" : "in_progress";
        next[idx] = { ...prev, text: baseTitle, status: nextStatus };
        return next;
      }
      const prefix = decision === "rejected" ? tr("chat.permissionRejectedPrefix") : decision === "cancelled" ? tr("chat.permissionCancelledPrefix") : tr("chat.permissionErrorPrefix");
      next[idx] = { ...prev, text: `${prefix}${baseTitle}`, status: "failed" };
      return next;
    }
    return null;
  }
  __name(applyToolTurnEvent, "applyToolTurnEvent");

  // packages/dsh-plugin-agent-mesh/ui/src/store-transcripts.ts
  var transcripts = new TranscriptLoader();
  var feedReads = /* @__PURE__ */ new Map();
  function releaseSession(store2, id) {
    feedReads.delete(id);
    store2.hydratedFeedSessions.delete(id);
    store2.commandsBySession.delete(id);
    store2.activityBySession.delete(id);
    store2.clearBoundSession(id);
    if (!store2.swarms.some((d) => d.members.some((m) => m.sessionId === id))) {
      store2.sessionFeedBySessionId.delete(id);
    }
  }
  __name(releaseSession, "releaseSession");
  function cancelTranscriptReads() {
    feedReads.clear();
    transcripts.cancelPending();
  }
  __name(cancelTranscriptReads, "cancelTranscriptReads");
  var transcriptSlice = {
    appendSessionFeed(sessionId, te) {
      if (!sessionId || !te) return;
      const list = this.sessionFeedBySessionId.get(sessionId) || [];
      const pushItem = /* @__PURE__ */ __name((item) => {
        const last = list[list.length - 1];
        if (last && (item.role === "assistant" || item.role === "thought") && last.role === item.role && last.streaming) {
          const grew = { ...last, text: last.text + item.text };
          const updated = [...list.slice(0, -1), grew];
          this.sessionFeedBySessionId.set(sessionId, updated);
          if (item.role === "assistant") {
            pushStreamText(`feed:${sessionId}\0${grew.id}`, grew.text);
            return;
          }
        } else {
          const created = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            ...item
          };
          const next = [
            ...list,
            created
          ];
          if (created.role === "assistant" && created.streaming) {
            for (let index = 0; index < next.length - 1; index += 1) {
              const record = next[index];
              if (record.role === "assistant" && record.streaming) {
                next[index] = { ...record, streaming: false };
              }
            }
            pushStreamText(`feed:${sessionId}\0${created.id}`, created.text);
          }
          if (next.length > 120) {
            this.sessionFeedBySessionId.set(sessionId, trimTranscriptMessages(next, 120));
          } else {
            this.sessionFeedBySessionId.set(sessionId, next);
          }
        }
        this.scheduleNotify();
      }, "pushItem");
      if (te.type === "thought_delta") {
        pushItem({ role: "thought", text: te.text, streaming: true });
      } else if (te.type === "text_delta") {
        pushItem({ role: "assistant", text: te.text, streaming: true });
      } else if (te.type === "tool_call" || te.type === "tool_update" || te.type === "permission_requested" || te.type === "permission_decided") {
        const next = applyToolTurnEvent(list, te, {
          createId: /* @__PURE__ */ __name(() => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, "createId"),
          maxItems: 120
        });
        if (next) {
          this.sessionFeedBySessionId.set(sessionId, next);
          this.scheduleNotify();
        }
      }
    },
    async loadSessionHistory(sessionId) {
      if (!sessionId || this.hydratedFeedSessions.has(sessionId) || feedReads.has(sessionId)) return;
      const request = /* @__PURE__ */ Symbol();
      feedReads.set(sessionId, request);
      const before = this.activityBySession.get(sessionId);
      try {
        const view = await apiJson(sessionUrl(sessionId, ""));
        if (feedReads.get(sessionId) !== request) return;
        const unchanged = before === this.activityBySession.get(sessionId);
        const events = view?.session?.recentEvents;
        if (Array.isArray(events) && events.length > 0 && (this.sessionFeedBySessionId.get(sessionId)?.length || 0) === 0) {
          for (const te of events) {
            if (unchanged) this.trackActivity(sessionId, te);
            this.appendSessionFeed(sessionId, te);
          }
        }
        if (unchanged && Array.isArray(view?.session?.plan)) {
          const prev = this.activityBySession.get(sessionId) || {};
          this.activityBySession.set(sessionId, { ...prev, plan: view.session.plan });
        }
        this.hydratedFeedSessions.add(sessionId);
        this.notify();
      } catch (error) {
        if (feedReads.get(sessionId) === request) console.warn("[agent-mesh] member history unavailable:", error);
      } finally {
        if (feedReads.get(sessionId) === request) feedReads.delete(sessionId);
      }
    },
    /** Full restore is retained for legacy snapshots without version metadata. */
    hydrateTranscripts() {
      if (this.transcriptsLoaded) return Promise.resolve();
      if (this.transcriptsLoading) return this.transcriptsLoading;
      const run = (async () => {
        try {
          const data = await apiJson(
            "/agent-mesh/api/bindings"
          );
          if (mergeSavedTranscripts(this, data.bindings || {})) {
            keepRowsVisible();
            this.notify();
          }
          this.transcriptsLoaded = true;
        } catch (error) {
          console.warn("[agent-mesh] could not restore saved transcripts:", error);
        } finally {
          this.transcriptsLoading = null;
        }
      })();
      this.transcriptsLoading = run;
      return run;
    },
    transcriptReady(id, adapterId) {
      const binding = this.bindings[id];
      return !binding || binding.adapterId !== adapterId || Boolean(this.messagesByPair.get(`${id}:${adapterId}`)?.some((m) => m.role === "user")) || (binding.updatedAt ? transcripts.ready(this, id) : this.transcriptsLoaded);
    },
    async restoreBeforeSend(id, adapterId) {
      const binding = this.bindings[id];
      if (!binding || binding.adapterId !== adapterId) return false;
      if (!binding.updatedAt) {
        await this.hydrateTranscripts();
        return this.transcriptsLoaded && this.bindings[id]?.adapterId === adapterId;
      }
      await transcripts.load(this, id);
      return transcripts.ready(this, id) && this.bindings[id]?.adapterId === adapterId;
    },
    ensureTranscript(pair) {
      const id = pair.slice(0, pair.lastIndexOf(":"));
      const binding = this.bindings[id];
      if (!binding || pair !== `${id}:${binding.adapterId}` || !this.isExternal(id)) return;
      if (this.messagesByPair.get(pair)?.some((m) => m.role === "user")) return;
      if (binding.updatedAt) void transcripts.load(this, id);
      else void this.hydrateTranscripts();
    },
    appendMessage(pair, item) {
      const list = this.messagesByPair.get(pair) || [];
      const wasEmpty = list.length === 0;
      const last = list[list.length - 1];
      if (last && (item.role === "assistant" || item.role === "thought") && last.role === item.role && last.streaming) {
        const grew = { ...last, text: last.text + item.text };
        const updated = [...list.slice(0, -1), grew];
        this.messagesByPair.set(pair, updated);
        if (item.role === "assistant") {
          pushStreamText(`chat:${pair}\0${grew.id}`, grew.text);
          return;
        }
      } else {
        const created = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ...item
        };
        const next = [
          ...list,
          created
        ];
        if (created.role === "assistant" && created.streaming) {
          for (let index = 0; index < next.length - 1; index += 1) {
            const record = next[index];
            if (record.role === "assistant" && record.streaming) {
              next[index] = { ...record, streaming: false };
            }
          }
          pushStreamText(`chat:${pair}\0${created.id}`, created.text);
        }
        const capped = next.length > 150 ? trimTranscriptMessages(next, 150) : next;
        this.messagesByPair.set(pair, capped);
        if (wasEmpty) {
          keepRowsVisible();
        }
      }
      this.scheduleNotify();
    },
    /** Latest tool call and plan per session, including sessions no DSH conversation is bound to. */
    trackActivity(sessionId, te) {
      if (!sessionId || !te) return;
      const prev = this.activityBySession.get(sessionId) || {};
      let next = null;
      if (te.type === "tool_call" || te.type === "tool_update") {
        next = {
          ...prev,
          lastTool: {
            id: te.toolCallId,
            title: te.title || prev.lastTool?.title || "",
            status: te.status || prev.lastTool?.status || ""
          }
        };
      } else if (te.type === "plan") {
        next = { ...prev, plan: te.entries || [] };
      } else if (te.type === "plan_cleared") {
        next = { ...prev, plan: null };
      }
      if (!next) return;
      this.activityBySession.set(sessionId, next);
      this.scheduleNotify();
    },
    appendTurnEvent(acpSessionId, te) {
      this.trackActivity(acpSessionId, te);
      this.appendSessionFeed(acpSessionId, te);
      if (!te) return;
      if (te.type === "commands_update") {
        this.commandsBySession.set(acpSessionId, te.commands || []);
        this.scheduleNotify();
        return;
      }
      const pair = this.findPairByBoundSession(acpSessionId);
      if (!pair) return;
      if (te.type === "thought_delta") {
        this.appendMessage(pair, { role: "thought", text: te.text, streaming: true });
      } else if (te.type === "text_delta") {
        this.appendMessage(pair, { role: "assistant", text: te.text, streaming: true });
      } else if (te.type === "tool_call" || te.type === "tool_update" || te.type === "permission_requested" || te.type === "permission_decided") {
        const list = this.messagesByPair.get(pair) || [];
        const wasEmpty = list.length === 0;
        const next = applyToolTurnEvent(list, te, {
          createId: /* @__PURE__ */ __name(() => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, "createId"),
          appendMissingUpdate: true,
          maxItems: 150
        });
        if (next) {
          this.messagesByPair.set(pair, next);
          if (wasEmpty && next.length > 0) keepRowsVisible();
          this.scheduleNotify();
        }
      } else if (te.type === "usage") {
        this.usageByPair.set(pair, {
          used: te.used,
          size: te.size,
          cost: te.cost ?? null,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
        this.scheduleNotify();
      } else if (te.type === "plan") {
        this.planByPair.set(pair, te.entries || []);
        this.scheduleNotify();
      } else if (te.type === "plan_cleared") {
        this.planByPair.delete(pair);
        this.scheduleNotify();
      } else if (te.type === "notice") {
        const list = this.noticesByPair.get(pair) || [];
        this.noticesByPair.set(pair, [
          ...list,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            severity: te.severity,
            title: te.title,
            description: te.description
          }
        ]);
        this.scheduleNotify();
      } else if (te.type === "config_update") {
        void this.refreshState();
      } else if (te.type === "cursor_update") {
        const updated = attachCursorToLatestUserMessage(
          this.messagesByPair.get(pair) || [],
          te.cursorId,
          te.capabilities
        );
        if (updated) {
          this.messagesByPair.set(pair, updated);
          this.scheduleNotify();
        }
      }
    }
  };

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-objective.ts
  function newerObjective(base, other) {
    if (!other || other.id !== base.id || other.objective.revision <= base.objective.revision) return base;
    return { ...base, goal: other.goal, objective: other.objective };
  }
  __name(newerObjective, "newerObjective");
  function mergeObjectiveSnapshot(current, incoming) {
    const previous = new Map(current.map((entry) => [entry.swarm.id, entry.swarm]));
    return incoming.map((entry) => {
      const swarm3 = newerObjective(entry.swarm, previous.get(entry.swarm.id));
      return swarm3 === entry.swarm ? entry : { ...entry, swarm: swarm3 };
    });
  }
  __name(mergeObjectiveSnapshot, "mergeObjectiveSnapshot");
  async function updateObjective(store2, id, input) {
    const detail = await apiJson(`/agent-mesh/api/swarms/${encodeURIComponent(id)}/goal`, {
      method: "POST",
      body: JSON.stringify(input)
    });
    const current = store2.swarms.find((entry) => entry.swarm.id === id)?.swarm;
    if (!current) return;
    const swarm3 = newerObjective(current, detail.swarm);
    if (swarm3 !== current && store2.patchSwarm(id, { swarm: swarm3 })) store2.notify();
  }
  __name(updateObjective, "updateObjective");

  // packages/dsh-plugin-agent-mesh/ui/src/config.ts
  function localizeOption(map, id, fallback) {
    const key = String(id || "");
    return map[key] || map[key.toLowerCase()] || fallback || key;
  }
  __name(localizeOption, "localizeOption");
  function asPermissionPolicy(value) {
    return value === "auto_allow" || value === "read_only" || value === "deny_all" || value === "ask_user" ? value : void 0;
  }
  __name(asPermissionPolicy, "asPermissionPolicy");
  function swarmPermissionFromPolicy(policy) {
    return policy === "read_only" || policy === "deny_all" ? "read_only" : "workspace_full";
  }
  __name(swarmPermissionFromPolicy, "swarmPermissionFromPolicy");
  function acpPolicyFromSwarmPermission(permission) {
    if (permission === "read_only") return "read_only";
    if (permission === "workspace_full") return "auto_allow";
    return "ask_user";
  }
  __name(acpPolicyFromSwarmPermission, "acpPolicyFromSwarmPermission");
  function formatModelLabel(modelId, caps) {
    const raw = String(modelId || "").trim();
    if (!raw) return "";
    const option = caps?.models?.options.find((opt) => opt.id === raw);
    if (option?.label && !option.label.startsWith("[") && !option.label.startsWith("{")) {
      return option.label;
    }
    if (raw.startsWith("[")) {
      const tokens = raw.match(/"([^"]+)"/g);
      if (tokens && tokens.length > 0) {
        const last = tokens[tokens.length - 1].slice(1, -1).trim();
        if (last) return last;
      }
    }
    return raw;
  }
  __name(formatModelLabel, "formatModelLabel");
  function flattenConfigOptions(rawOptions) {
    if (!Array.isArray(rawOptions)) return [];
    const out = [];
    for (const entry of rawOptions) {
      if (!entry || typeof entry !== "object") continue;
      if (Array.isArray(entry.options)) {
        const groupLabel = entry.name || entry.group || "";
        for (const child of entry.options) {
          if (!child || typeof child !== "object" || child.value === void 0) continue;
          out.push({
            id: String(child.value),
            label: child.name || String(child.value),
            ...groupLabel ? { group: groupLabel } : {},
            ...child.description ? { description: child.description } : {}
          });
        }
        continue;
      }
      if (entry.value === void 0) continue;
      out.push({
        id: String(entry.value),
        label: entry.name || String(entry.value),
        ...entry.description ? { description: entry.description } : {}
      });
    }
    return out;
  }
  __name(flattenConfigOptions, "flattenConfigOptions");
  function renderSelectOptions(options) {
    const hasGroups = options.some((opt) => opt.group);
    if (!hasGroups) {
      return options.map(
        (opt) => h("option", { key: opt.id, value: opt.id, title: opt.description || void 0 }, opt.label)
      );
    }
    const groups = [];
    const byGroup = /* @__PURE__ */ new Map();
    for (const opt of options) {
      const key = opt.group || "";
      if (!byGroup.has(key)) {
        const bucket = [];
        byGroup.set(key, bucket);
        groups.push([key, bucket]);
      }
      byGroup.get(key).push(opt);
    }
    return groups.map(
      ([groupLabel, items]) => groupLabel ? h(
        "optgroup",
        { key: groupLabel, label: groupLabel },
        ...items.map(
          (opt) => h("option", { key: opt.id, value: opt.id, title: opt.description || void 0 }, opt.label)
        )
      ) : items.map(
        (opt) => h("option", { key: opt.id, value: opt.id, title: opt.description || void 0 }, opt.label)
      )
    );
  }
  __name(renderSelectOptions, "renderSelectOptions");
  function configOptionsOf(caps) {
    return caps?.configOptions || [];
  }
  __name(configOptionsOf, "configOptionsOf");
  function extractCaps(adapter, liveSession) {
    const caps = liveSession ? {
      models: liveSession.models,
      modes: liveSession.modes,
      configOptions: liveSession.configOptions
    } : adapter?.capabilities;
    if (!caps) return { models: null, efforts: null, modes: null };
    let models = null;
    const modelCfg = configOptionsOf(caps).find(
      (o) => o.category === "model" || o.id === "model"
    );
    const modelCfgOptions = modelCfg ? flattenConfigOptions(modelCfg.options) : [];
    if (modelCfg && modelCfgOptions.length > 0) {
      models = {
        source: "config",
        configId: modelCfg.id,
        currentId: String(modelCfg.currentValue || ""),
        options: modelCfgOptions
      };
    } else if (caps.models?.availableModels?.length) {
      models = {
        source: "models",
        currentId: caps.models.currentModelId || "",
        options: caps.models.availableModels.map((m) => ({
          id: m.modelId,
          label: m.name || m.modelId,
          ...m.description ? { description: m.description } : {}
        }))
      };
    }
    let efforts = null;
    const effortCfg = configOptionsOf(caps).find(
      (o) => o.category === "thought_level" || /reason|thought|effort/i.test(String(o.id || ""))
    );
    const effortCfgOptions = effortCfg ? flattenConfigOptions(effortCfg.options) : [];
    if (effortCfg && effortCfgOptions.length > 0) {
      efforts = {
        configId: effortCfg.id,
        label: effortCfg.name || tr("chat.effortConfigFallback"),
        currentId: String(effortCfg.currentValue || ""),
        options: effortCfgOptions
      };
    }
    let modes = null;
    if (caps.modes?.availableModes?.length) {
      modes = {
        currentId: caps.modes.currentModeId || "",
        options: caps.modes.availableModes.map((m) => ({
          id: m.id,
          label: m.name || m.id,
          ...m.description ? { description: m.description } : {}
        }))
      };
    }
    return { models, efforts, modes };
  }
  __name(extractCaps, "extractCaps");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-shared.ts
  var SWARM_COORDINATOR = "coordinator";
  var AUTONOMY_STORAGE_KEY = "agent-mesh:swarm-autonomy-mode";
  function depthLabel(depth) {
    return depth === 0 ? tr("swarm.roleCoordinator") : depth === 1 ? tr("swarm.roleMember") : tr("swarm.roleSubAgent");
  }
  __name(depthLabel, "depthLabel");
  var AUTONOMY_LABELS = {
    get autonomous() {
      return tr("swarm.autonomyAuto");
    },
    get supervised() {
      return tr("swarm.autonomySupervised");
    },
    get manual_step() {
      return tr("swarm.autonomySupervised");
    }
  };
  var AUTONOMY_SHORT_LABELS = {
    get supervised() {
      return tr("swarm.autonomySupervised");
    },
    get autonomous() {
      return tr("swarm.autonomyAuto");
    }
  };
  function isSwarmAutonomyMode(value) {
    return value === "autonomous" || value === "supervised" || value === "manual_step";
  }
  __name(isSwarmAutonomyMode, "isSwarmAutonomyMode");
  function uiAutonomyMode(value, fallback = "supervised") {
    if (value === "autonomous") return "autonomous";
    if (value === "supervised" || value === "manual_step") return "supervised";
    return fallback;
  }
  __name(uiAutonomyMode, "uiAutonomyMode");
  function readStoredAutonomyMode(fallback) {
    try {
      if (typeof localStorage === "undefined") return fallback;
      const raw = localStorage.getItem(AUTONOMY_STORAGE_KEY);
      return isSwarmAutonomyMode(raw) ? uiAutonomyMode(raw, fallback) : fallback;
    } catch (error) {
      console.warn("[agent-mesh] failed to read saved autonomyMode", error);
      return fallback;
    }
  }
  __name(readStoredAutonomyMode, "readStoredAutonomyMode");
  function writeStoredAutonomyMode(mode) {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(AUTONOMY_STORAGE_KEY, mode);
    } catch (error) {
      console.warn("[agent-mesh] failed to persist autonomyMode", error);
    }
  }
  __name(writeStoredAutonomyMode, "writeStoredAutonomyMode");
  function autonomyLabel(mode) {
    return AUTONOMY_LABELS[mode || "autonomous"] || AUTONOMY_LABELS.autonomous;
  }
  __name(autonomyLabel, "autonomyLabel");

  // packages/dsh-plugin-agent-mesh/ui/src/store-swarm-view.ts
  function memberVersionKey(swarmId, memberName) {
    return `${swarmId}:${memberName}`;
  }
  __name(memberVersionKey, "memberVersionKey");
  function memberVersionTranscriptKey(swarmId, memberName, version2) {
    return `${memberVersionKey(swarmId, memberName)}:${version2}`;
  }
  __name(memberVersionTranscriptKey, "memberVersionTranscriptKey");
  function findSwarmMember(swarms, swarmId, memberName) {
    const detail = swarms.find((entry) => entry.swarm.id === swarmId);
    return detail?.members.find((member) => member.name === memberName) ?? null;
  }
  __name(findSwarmMember, "findSwarmMember");
  function findSwarmCoordinator(detail) {
    return detail.members.find((member) => member.role === "coordinator") ?? detail.members.find((member) => member.name === SWARM_COORDINATOR) ?? null;
  }
  __name(findSwarmCoordinator, "findSwarmCoordinator");
  var swarmViewSlice = {
    getSwarmDraft(sessionId) {
      return this.swarmDraftBySession.get(sessionId) || {
        active: false,
        permissionCeiling: "workspace_full",
        autonomyMode: readStoredAutonomyMode("supervised"),
        slots: []
      };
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
        const existing = prev.slots.find((slot2) => slot2.adapterId === adapterId);
        if (existing) {
          this.ensureProbed(adapterId);
          return existing;
        }
      }
      const ceiling = prev.permissionCeiling || "workspace_full";
      const globalPermission = swarmPermissionFromPolicy(this.settings?.defaultPermissionPolicy);
      const permission = ceiling === "read_only" || globalPermission === "read_only" ? "read_only" : "workspace_full";
      const slot = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        adapterId,
        name: "",
        model: "",
        reasoningEffort: "",
        permission,
        workspaceMode: permission === "read_only" ? "inherit" : ""
      };
      this.swarmDraftBySession.set(sessionId, {
        ...prev,
        active: true,
        slots: [...prev.slots, slot]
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
        slots: prev.slots.map((slot) => slot.id === slotId ? { ...slot, ...patch } : slot)
      });
      this.notify();
    },
    removeSwarmSlot(sessionId, slotId) {
      if (!sessionId) return;
      const prev = this.getSwarmDraft(sessionId);
      this.swarmDraftBySession.set(sessionId, {
        ...prev,
        slots: prev.slots.filter((slot) => slot.id !== slotId)
      });
      this.notify();
    },
    focusedSwarmMember(dshSessionId) {
      const detail = this.findSwarmForSession(dshSessionId);
      if (!detail) return null;
      const coordinator = findSwarmCoordinator(detail);
      const focus = this.memberFocusBySession.get(dshSessionId);
      if (!focus || focus.swarmId !== detail.swarm.id) return coordinator;
      const member = detail.members.find((item) => item.name === focus.memberName);
      if (!member || member.role === "coordinator" || member.name === SWARM_COORDINATOR) {
        return coordinator;
      }
      return member;
    },
    focusedMemberName(dshSessionId) {
      return this.focusedSwarmMember(dshSessionId)?.name || "";
    },
    focusSwarmMember(dshSessionId, memberName) {
      const detail = this.findSwarmForSession(dshSessionId);
      if (!detail || !memberName) return false;
      const member = detail.members.find((item) => item.name === memberName);
      if (!member) return false;
      const isCoordinator = member.role === "coordinator" || member.name === SWARM_COORDINATOR;
      if (isCoordinator) {
        this.memberFocusBySession.delete(dshSessionId);
      } else {
        this.memberFocusBySession.set(dshSessionId, {
          swarmId: detail.swarm.id,
          memberName: member.name
        });
      }
      this.notify();
      if (!isCoordinator && member.sessionId) void this.loadSessionHistory(member.sessionId);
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
        if (!detail || !member || member.role === "coordinator" || member.name === SWARM_COORDINATOR) {
          this.memberFocusBySession.delete(dshSessionId);
          changed = true;
        }
      }
      return changed;
    },
    setRightPaneState(patch) {
      if (patch.mode) this.rightPaneMode = patch.mode;
      if (patch.dshSessionId !== void 0) this.splitSessionId = patch.dshSessionId;
      if (patch.swarmId !== void 0) this.rightSwarmId = patch.swarmId;
      if (patch.tab) this.rightSwarmTab = patch.tab;
      if (patch.memberName !== void 0) this.rightInspectMember = patch.memberName;
      this.notify();
    },
    /** Selected historical version, or the member's active version when none is pinned. */
    selectedMemberVersion(swarmId, memberName) {
      const member = findSwarmMember(this.swarms, swarmId, memberName);
      return this.memberVersionSelection.get(memberVersionKey(swarmId, memberName)) ?? member?.activeVersion ?? 1;
    },
    /**
     * Pins the read-only view of one member to a historical version. Selecting the active version
     * clears the pin and restores the live feed; no ACP call is ever made from this path.
     */
    selectMemberVersion(swarmId, memberName, version2) {
      const member = findSwarmMember(this.swarms, swarmId, memberName);
      if (!member || !Number.isInteger(version2) || version2 < 1) return;
      const activeVersion = member.activeVersion ?? 1;
      if (!(member.sessionHistory ?? []).some((entry) => entry.version === version2)) return;
      const key = memberVersionKey(swarmId, memberName);
      if (version2 === activeVersion) this.memberVersionSelection.delete(key);
      else this.memberVersionSelection.set(key, version2);
      this.notify();
      if (version2 !== activeVersion) {
        void this.loadMemberVersion(swarmId, memberName, version2);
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
        error: this.memberVersionErrors.get(key) || "",
        events: transcript?.events ?? []
      };
    },
    async loadMemberVersion(swarmId, memberName, version2) {
      const key = memberVersionTranscriptKey(swarmId, memberName, version2);
      if (this.memberVersionTranscripts.has(key) || this.memberVersionLoading.has(key)) return;
      this.memberVersionLoading.add(key);
      this.memberVersionErrors.delete(key);
      this.notify();
      try {
        const data = await apiJson(
          `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/versions/${version2}`
        );
        this.memberVersionTranscripts.set(key, data);
      } catch (error) {
        this.memberVersionErrors.set(key, describeError(error, tr("swarm.loadVersionFailed")));
      } finally {
        this.memberVersionLoading.delete(key);
        this.notify();
      }
    }
  };

  // packages/dsh-plugin-agent-mesh/ui/src/store-swarm.ts
  function mergeSwarmMembers(existing, incoming) {
    if (existing.length === 0) return incoming;
    const byName = /* @__PURE__ */ new Map();
    const order = [];
    for (const member of incoming) {
      if (!member?.name) continue;
      byName.set(member.name, member);
      order.push(member.name);
    }
    for (const member of existing) {
      if (!member?.name || byName.has(member.name)) continue;
      byName.set(member.name, member);
      order.push(member.name);
    }
    return order.map((name) => byName.get(name));
  }
  __name(mergeSwarmMembers, "mergeSwarmMembers");
  function finishStream(rows) {
    return rows.map((row2) => row2.streaming ? { ...row2, streaming: false } : row2);
  }
  __name(finishStream, "finishStream");
  var swarmSlice = {
    /** One request for every swarm; the detail is inlined, so there is no per-swarm follow-up. */
    async refreshSwarms() {
      try {
        const data = await apiJson("/agent-mesh/api/swarms");
        this.swarms = mergeObjectiveSnapshot(this.swarms, data.swarms || []);
        this.recovered = data.recovered || [];
        this.pruneSwarmFocus();
        this.notify();
        this.clearErrors(tr("swarm.sourceLoadSwarm"));
      } catch (error) {
        this.reportError(tr("swarm.sourceLoadSwarm"), error, { retry: /* @__PURE__ */ __name(() => this.refreshSwarms(), "retry") });
      }
    },
    /**
     * One plain GET, never a poll: SSE pushes every later projection, this only primes a panel
     * that was opened while no swarm event was flowing.
     */
    async refreshInbox() {
      try {
        this.inbox = await apiJson("/agent-mesh/api/inbox");
        this.notify();
        this.clearErrors(tr("swarm.sourceLoadInbox"));
      } catch (error) {
        this.reportError(tr("swarm.sourceLoadInbox"), error, { retry: /* @__PURE__ */ __name(() => this.refreshInbox(), "retry") });
      }
    },
    async startSwarm(input) {
      const detail = await apiJson("/agent-mesh/api/swarms", {
        method: "POST",
        body: JSON.stringify(input)
      });
      this.upsertSwarm(detail);
      this.notify();
      return detail;
    },
    /**
     * Explicit cold resume of one interrupted swarm. The POST is the only thing that mounts it:
     * the scan itself never starts a process, and the returned detail replaces the recovered row.
     */
    async resumeRecoveredSwarm(swarmId) {
      const detail = await apiJson(
        `/agent-mesh/api/swarms/recovered/${encodeURIComponent(swarmId)}/resume`,
        { method: "POST", body: JSON.stringify({}) }
      );
      this.recovered = this.recovered.filter((entry) => entry.swarmId !== swarmId);
      this.upsertSwarm(detail);
      this.setRightPaneState({ mode: "swarm", swarmId: detail.swarm.id, tab: "graph", memberName: null });
      this.notify();
      return detail;
    },
    async swarmAction(swarmId, suffix, payload) {
      return apiJson(`/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}${suffix}`, {
        method: "POST",
        body: JSON.stringify(payload ?? {})
      });
    },
    async spawnSwarmMember(swarmId, payload) {
      const result = await apiJson(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members`,
        {
          method: "POST",
          body: JSON.stringify(payload)
        }
      );
      if (this.sseState !== "open") await this.refreshSwarms();
      return result;
    },
    /** Persists one operator edit of a proposed ghost card (#4). */
    async updateSwarmProposal(swarmId, memberName, patch) {
      const data = await apiJson(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
        { method: "PATCH", body: JSON.stringify(patch) }
      );
      return data.member;
    },
    /** Single-card delete of one proposed ghost; the endpoint is proposed-only by design. */
    async deleteSwarmProposal(swarmId, memberName) {
      return apiJson(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/proposal`,
        { method: "DELETE" }
      );
    },
    findSwarmForSession(dshSessionId) {
      if (!dshSessionId) return null;
      const candidateIds = /* @__PURE__ */ new Set();
      const target = this.targetBySession.get(dshSessionId);
      if (target) {
        const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
        if (bound) candidateIds.add(bound);
      }
      for (const [pair, sid] of this.boundSessionByPair.entries()) {
        if (pair.startsWith(`${dshSessionId}:`)) candidateIds.add(sid);
      }
      if (candidateIds.size === 0) return null;
      return this.swarms.find(
        (entry) => candidateIds.has(entry.coordinatorSessionId) || (entry.members || []).some((m) => m.sessionId && candidateIds.has(m.sessionId))
      ) || null;
    },
    upsertSwarm(detail) {
      if (!detail?.swarm?.id) return;
      const index = this.swarms.findIndex((entry) => entry.swarm.id === detail.swarm.id);
      if (index < 0) {
        this.swarms = [...this.swarms, detail];
        return;
      }
      const next = this.swarms.slice();
      next[index] = { ...detail, swarm: newerObjective(detail.swarm, next[index]?.swarm) };
      this.swarms = next;
    },
    patchSwarm(swarmId, patch) {
      const index = this.swarms.findIndex((entry) => entry.swarm.id === swarmId);
      if (index < 0) return false;
      const next = this.swarms.slice();
      next[index] = { ...next[index], ...patch };
      this.swarms = next;
      return true;
    },
    patchSwarmMember(swarmId, member) {
      const entry = this.swarms.find((item) => item.swarm.id === swarmId);
      if (!entry || !member?.name) return false;
      const index = entry.members.findIndex((item) => item.name === member.name);
      const members = index < 0 ? [...entry.members, member] : entry.members.map((item, position) => position === index ? member : item);
      return this.patchSwarm(swarmId, { members });
    },
    /** Merges a swarm event into the snapshot; false when the swarm is unknown. */
    applySwarmEvent(ev) {
      if (ev.type === "swarm_inbox") {
        this.inbox = ev.inbox;
        this.scheduleNotify();
        return true;
      }
      const swarmId = ev.swarmId;
      const entry = this.swarms.find((item) => item.swarm.id === swarmId);
      if (ev.type === "swarm_started") {
        const coldResume = ev.coldResume ?? entry?.coldResume;
        const worktreeHealth = ev.worktreeHealth ?? entry?.worktreeHealth;
        const mergedMembers = mergeSwarmMembers(entry?.members || [], ev.members || []);
        this.upsertSwarm({
          swarm: ev.swarm,
          members: mergedMembers,
          memberPhases: ev.memberPhases ?? entry?.memberPhases,
          budget: ev.budget,
          edges: entry?.edges || [],
          board: entry?.board || [],
          pendingRestores: entry?.pendingRestores || [],
          joinGroups: entry?.joinGroups || [],
          coordinatorSessionId: ev.coordinatorSessionId,
          filePath: entry?.filePath || "",
          ...coldResume ? { coldResume } : {},
          ...worktreeHealth ? { worktreeHealth } : {}
        });
        this.scheduleNotify();
        return true;
      }
      if (!entry) return false;
      if (ev.type === "swarm_turn" && ev.phase !== "started") {
        const sessionId = ev.sessionId ?? entry.members.find((m) => m.name === ev.memberName)?.sessionId;
        if (sessionId) {
          const feed = this.sessionFeedBySessionId.get(sessionId);
          if (feed) this.sessionFeedBySessionId.set(sessionId, finishStream(feed));
          const pair = this.findPairByBoundSession(sessionId);
          const messages = pair && this.messagesByPair.get(pair);
          if (pair && messages) this.messagesByPair.set(pair, finishStream(messages));
        }
      } else if (ev.type === "swarm_member_state") {
        if (!this.patchSwarmMember(swarmId, ev.member)) return false;
      } else if (ev.type === "swarm_member_rollover") {
        if (!this.patchSwarmMember(swarmId, ev.member)) return false;
        const key = memberVersionKey(swarmId, ev.member.name);
        this.memberVersionSelection.delete(key);
        for (const transcriptKey of Array.from(this.memberVersionTranscripts.keys())) {
          if (transcriptKey.startsWith(`${key}:`)) this.memberVersionTranscripts.delete(transcriptKey);
        }
      } else if (ev.type === "swarm_board_posted") {
        const seen = new Set(entry.board.map((post) => post.seq));
        const added = [ev.message, ...ev.breakerMessages || []].filter(
          (post) => post && !seen.has(post.seq)
        );
        this.patchSwarm(swarmId, {
          board: [...entry.board, ...added],
          swarm: { ...entry.swarm, boardHeadSeq: ev.boardHeadSeq ?? entry.swarm.boardHeadSeq }
        });
      } else if (ev.type === "swarm_goal") {
        const swarm3 = newerObjective(entry.swarm, ev.swarm);
        if (swarm3 === entry.swarm) return true;
        this.patchSwarm(swarmId, { swarm: swarm3 });
      } else if (ev.type === "swarm_autonomy") {
        this.patchSwarm(swarmId, { swarm: newerObjective(ev.swarm, entry.swarm) });
      } else if (ev.type === "swarm_budget") {
        this.patchSwarm(swarmId, {
          budget: ev.budget,
          swarm: { ...entry.swarm, status: ev.status, attentionReason: ev.attentionReason }
        });
      } else if (ev.type === "swarm_restores") {
        this.patchSwarm(swarmId, { pendingRestores: ev.pendingRestores || [] });
      } else if (ev.type === "swarm_warning") {
        const list = this.swarmWarnings.get(swarmId) || [];
        this.swarmWarnings.set(swarmId, [...list, ev.message].slice(-3));
      } else if (ev.type === "swarm_shutdown") {
        this.swarms = this.swarms.filter((item) => item.swarm.id !== swarmId);
        this.swarmWarnings.delete(swarmId);
      }
      this.pruneSwarmFocus();
      this.scheduleNotify();
      return true;
    }
  };

  // packages/dsh-plugin-agent-mesh/ui/src/store-sse.ts
  async function diagnoseLink() {
    try {
      const state = await apiJson("/agent-mesh/api/state?lite=1", {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(8e3)
      });
      return Array.isArray(state?.adapters) ? "sseStream" : "sseService";
    } catch (error) {
      if (!(error instanceof ApiError)) return "sseService";
      if (error.status === 401 || error.status >= 300 && error.status < 400) return "sseLogin";
      if (error.status !== 403) return "sseService";
      if (/untrusted host/i.test(error.message)) return "sseHost";
      if (/cross-origin|origin does not match/i.test(error.message)) return "sseOrigin";
      return "sseDenied";
    }
  }
  __name(diagnoseLink, "diagnoseLink");
  var sseSlice = {
    connectSse() {
      if (typeof EventSource === "undefined" || this.es) return;
      const es = new EventSource("/agent-mesh/api/events?lite=1");
      this.es = es;
      this.sseState = "connecting";
      this.sseIssue = null;
      let generation = 0;
      es.onopen = () => {
        if (this.es !== es) return;
        generation++;
        this.sseIssue = null;
        this.sseState = "open";
        this.scheduleNotify();
      };
      es.onerror = async () => {
        if (this.es !== es) return;
        const closed = es.readyState === 2;
        if (this.sseState === "error" && (!closed || this.sseIssue)) return;
        const attempt = ++generation;
        this.sseState = "error";
        this.sseIssue = closed ? "sseStream" : null;
        this.notify();
        await Promise.resolve();
        if (this.es !== es || attempt !== generation) return;
        const issue = await diagnoseLink();
        if (this.es !== es || attempt !== generation) return;
        if (!closed && (issue === "sseStream" || issue === "sseService")) return;
        es.close();
        this.es = null;
        this.sseIssue = issue;
        this.notify();
      };
      es.onmessage = (msg) => {
        let ev;
        try {
          ev = JSON.parse(msg.data);
        } catch (error) {
          this.reportError(tr("common.sourceLiveEvents"), error, { fallback: tr("common.liveEventUnparsable") });
          return;
        }
        try {
          if (ev.type === "snapshot") {
            const hasInlineSwarms = Array.isArray(ev.swarms) && (ev.swarms.length === 0 || Array.isArray(ev.swarms[0]?.board));
            if (hasInlineSwarms) {
              this.swarms = mergeObjectiveSnapshot(this.swarms, ev.swarms);
            }
            const previous = this.bindings;
            this.applySnapshot(ev);
            const requests = [];
            for (const [id, binding] of Object.entries(ev.bindings ?? {})) {
              if (!previous[id] || previous[id].updatedAt === binding.updatedAt) continue;
              const live = this.messagesByPair.get(`${id}:${binding.adapterId}`);
              if (!live?.length) continue;
              const swarm3 = binding.acpSessionId && this.swarms.some((d) => d.coordinatorSessionId === binding.acpSessionId);
              if (swarm3 || !live.some((m) => m.role === "user")) requests.push(transcripts.load(this, id));
            }
            if (requests.length) {
              const loading = Promise.all(requests).then(() => {
                if (this.transcriptsLoading === loading) this.transcriptsLoading = null;
              });
              this.transcriptsLoading = loading;
            }
            if (!hasInlineSwarms) void this.refreshSwarms();
            return;
          }
          if (ev.type === "capabilities_updated" && ev.adapterId && ev.capabilities) {
            this.adapters = this.adapters.map(
              (a) => a.id === ev.adapterId ? { ...a, capabilities: ev.capabilities } : a
            );
            this.scheduleNotify();
            return;
          }
          if (handleQuotaSseEvent(ev, this)) return;
          if (ev.type === "bindings_updated") {
            this.applySnapshot({ bindings: ev.bindings || {} });
            return;
          }
          if (handleRuntimeEvent(ev, this)) return;
          if (ev.type === "ask_bound" && ev.requestKey && ev.sessionId) {
            if (ev.view) this.mergeSessionView(ev.view);
            this.clearBoundSession(ev.sessionId);
            this.boundSessionByPair.set(ev.requestKey, ev.sessionId);
            this.syncSessionDerived();
            this.scheduleNotify();
            return;
          }
          if (ev.type === "turn_event") {
            this.appendTurnEvent(ev.sessionId, ev.event);
            return;
          }
          if (ev.type === "swarm_inbox") {
            this.inbox = ev.inbox ?? this.inbox;
            this.scheduleNotify();
            return;
          }
          if (typeof ev.type === "string" && ev.type.startsWith("swarm_")) {
            if (!this.applySwarmEvent(ev)) void this.refreshSwarms();
            return;
          }
          if (ev.type === "session_status" || ev.type === "session_closed" || ev.type === "session_spawned") {
            if (ev.view && this.mergeSessionView(ev.view)) {
              if (ev.type === "session_closed") {
                releaseSession(this, ev.view.session.id);
              }
              this.syncSessionDerived();
              this.scheduleNotify();
              return;
            }
            if (ev.type === "session_spawned") {
              void this.refreshState();
              return;
            }
            const status = ev.type === "session_closed" ? "closed" : ev.status;
            if (ev.type === "session_closed" && ev.sessionId) {
              releaseSession(this, ev.sessionId);
            }
            if (this.patchSession(ev.sessionId, { status })) this.scheduleNotify();
            else void this.refreshState();
            return;
          }
          if (ev.type === "config_updated" && ev.settings) {
            this.applySnapshot({ settings: ev.settings });
            return;
          }
          if (ev.type === "session_merged" || ev.type === "config_updated") {
            void this.refreshState();
          }
        } catch (error) {
          this.reportError(tr("common.sourceLiveEvents"), error, { fallback: tr("common.liveEventFailed") });
        }
      };
    }
  };

  // packages/dsh-plugin-agent-mesh/ui/src/store-notices.ts
  var MAX_TOASTS = 5;
  var toastSeq = 0;
  function upsertToast(list, source, message, options = {}) {
    const index = list.findIndex((toast) => toast.source === source && toast.message === message);
    const previous = index >= 0 ? list[index] : null;
    toastSeq += 1;
    const entry = {
      id: previous?.id ?? `toast-${toastSeq}`,
      source,
      message,
      level: options.level ?? "error",
      at: Date.now(),
      count: (previous?.count ?? 0) + 1,
      ...options.retry ? { retry: options.retry } : {}
    };
    const rest = index >= 0 ? list.filter((_, position) => position !== index) : list;
    return [...rest, entry].slice(-MAX_TOASTS);
  }
  __name(upsertToast, "upsertToast");
  var noticeSlice = {
    showError(source, text, options) {
      if (!text) {
        this.clearErrors(source);
        return;
      }
      this.toasts = upsertToast(this.toasts, source, text, options);
      this.notify();
    },
    /** Plain-language failure: the server text is only kept when it maps to a known hint. */
    reportError(source, error, options = {}) {
      this.showError(source, describeError(error, options.fallback || tr("common.sourceFailed", { source })), options);
    },
    /** Swarm start failures are written for the user; the sanitised hint would hide the reason. */
    reportServerError(source, error, options = {}) {
      const lead = options.fallback || tr("common.sourceFailed", { source });
      const raw = error instanceof Error ? error.message : String(error ?? "");
      this.showError(source, raw ? tr("common.leadWithDetail", { lead, raw }) : lead, options);
    },
    clearErrors(source) {
      const next = this.toasts.filter((toast) => toast.source !== source);
      if (next.length === this.toasts.length) return;
      this.toasts = next;
      this.notify();
    },
    dismissToast(id) {
      const next = this.toasts.filter((toast) => toast.id !== id);
      if (next.length === this.toasts.length) return;
      this.toasts = next;
      this.notify();
    },
    /**
     * Runs the failed operation again. The entry leaves the queue first: the operation reports its
     * own failure, so a second failure comes back as a fresh entry and a success leaves nothing.
     */
    async retryToast(id) {
      const toast = this.toasts.find((entry) => entry.id === id);
      if (!toast?.retry) return;
      this.dismissToast(id);
      try {
        await toast.retry();
      } catch (error) {
        this.reportError(toast.source, error, { retry: toast.retry, level: toast.level });
      }
    }
  };

  // packages/dsh-plugin-agent-mesh/ui/src/store.ts
  var coreSlice = {
    notify() {
      for (const fn of this.listeners) {
        try {
          fn();
        } catch (error) {
          this.toasts = upsertToast(this.toasts, tr("common.sourceUiUpdate"), describeError(error, tr("common.uiUpdateFailed")));
          console.error("[agent-mesh] store listener failed:", error);
        }
      }
    },
    /** Coalesces SSE-driven updates to animation-frame cadence (60fps) for smooth streaming. */
    scheduleNotify() {
      if (this.notifyRaf || this.notifyTimer) return;
      if (typeof requestAnimationFrame === "function") {
        this.notifyRaf = requestAnimationFrame(() => {
          this.notifyRaf = null;
          this.notify();
        });
        return;
      }
      this.notifyTimer = setTimeout(() => {
        this.notifyTimer = null;
        this.notify();
      }, 16);
    },
    prewarmAgent(adapterId, cwd) {
      if (!adapterId || this.settings?.interactiveWarmMode === "economy") return;
      const effectiveCwd = cwd || this.settings?.defaultCwd || "";
      if (!effectiveCwd) return;
      const adapter = this.adapters.find((a) => a.id === adapterId);
      if (adapter && (!adapter.found || !adapter.enabled)) return;
      const key = `${adapterId}:${effectiveCwd}`;
      const last = this.prewarmedAt.get(key) || 0;
      if (Date.now() - last < 15e3) return;
      this.prewarmedAt.set(key, Date.now());
      void apiJson("/agent-mesh/api/prewarm", {
        method: "POST",
        body: JSON.stringify({ adapterId, cwd: effectiveCwd })
      }).catch(() => {
      });
    },
    /** Patches one session in place; false when the session is not in the current snapshot. */
    patchSession(sessionId, patch) {
      let hit = false;
      this.sessions = this.sessions.map((view) => {
        if (view.session?.id !== sessionId) return view;
        hit = true;
        return { ...view, session: { ...view.session, ...patch } };
      });
      return hit;
    },
    /** Replaces (or appends) one session view; the lifecycle events already carry it. */
    mergeSessionView(view) {
      if (!view?.session?.id) return false;
      const index = this.sessions.findIndex((item) => item.session?.id === view.session.id);
      if (index < 0) {
        this.sessions = [...this.sessions, view];
        return true;
      }
      const next = this.sessions.slice();
      next[index] = view;
      this.sessions = next;
      return true;
    },
    /** The mesh session bound to a DSH session, preferring the adapter it currently targets. */
    coordinatorDefault(dshSessionId) {
      if (!dshSessionId) return "";
      const target = this.targetBySession.get(dshSessionId);
      if (target) {
        const bound = this.boundSessionByPair.get(`${dshSessionId}:${target}`);
        if (bound) return bound;
      }
      for (const [pair, sessionId] of this.boundSessionByPair.entries()) {
        if (pair.startsWith(`${dshSessionId}:`)) return sessionId;
      }
      return "";
    },
    /** The newest prompt the user sent through Agent Mesh in this DSH session. */
    lastUserPrompt(dshSessionId) {
      if (!dshSessionId) return "";
      const target = this.targetBySession.get(dshSessionId);
      const pairs = [...this.messagesByPair.keys()].filter(
        (pair) => pair.startsWith(`${dshSessionId}:`)
      );
      const preferred = target ? `${dshSessionId}:${target}` : "";
      if (preferred && pairs.includes(preferred)) {
        pairs.splice(pairs.indexOf(preferred), 1);
        pairs.unshift(preferred);
      }
      for (const pair of pairs) {
        const hit = (this.messagesByPair.get(pair) || []).filter((message) => message.role === "user" && message.text).pop();
        if (hit) return hit.text;
      }
      return "";
    },
    subscribe(fn) {
      this.listeners.add(fn);
      this.retain();
      return () => {
        this.listeners.delete(fn);
        this.release();
      };
    },
    retain() {
      this.refCount += 1;
      if (this.refCount === 1) {
        if (typeof EventSource !== "undefined") {
          this.connectSse();
        } else {
          void this.refreshState();
        }
      }
    },
    release() {
      this.refCount = Math.max(0, this.refCount - 1);
      if (!this.refCount) cancelTranscriptReads();
      if (this.refCount === 0 && this.es) {
        this.es.close();
        this.es = null;
      }
      if (this.refCount === 0 && this.notifyTimer) {
        clearTimeout(this.notifyTimer);
        this.notifyTimer = null;
      }
      if (this.refCount === 0 && this.notifyRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.notifyRaf);
        this.notifyRaf = null;
      }
    },
    applySnapshot(data) {
      if (data.startup) setStartup(this, data.startup);
      if (Array.isArray(data.adapters)) this.adapters = data.adapters;
      if (data.settings) {
        if (this.settings?.interactiveWarmMode !== data.settings.interactiveWarmMode) this.prewarmedAt.clear();
        this.settings = data.settings;
      }
      if (Array.isArray(data.sessions)) {
        const live = new Set(data.sessions.filter((v) => v.session.status !== "closed").map((v) => v.session.id));
        for (const { session } of this.sessions) {
          if (session.status !== "closed" && !live.has(session.id)) releaseSession(this, session.id);
        }
        this.sessions = data.sessions;
        this.sessionsLoaded = true;
      }
      if (Array.isArray(data.pendingApprovals)) this.pendingApprovals = data.pendingApprovals;
      if (data.inbox) this.inbox = data.inbox;
      if (Array.isArray(data.recovered)) this.recovered = data.recovered;
      if (data.bindings) {
        transcripts.prune(data.bindings);
        this.bindings = data.bindings;
        for (const id of [...this.targetBySession.keys()]) {
          if (!this.bindings[id]) this.targetBySession.delete(id);
        }
        for (const [dshId, b] of Object.entries(this.bindings)) {
          if (b.adapterId) this.targetBySession.set(dshId, b.adapterId);
          const pair = `${dshId}:${b.adapterId}`;
          if (b.acpSessionId && !this.boundSessionByPair.has(pair)) {
            const live = this.sessions.find(
              (v) => v.session?.id === b.acpSessionId && v.session.status !== "closed"
            );
            if (live) this.boundSessionByPair.set(pair, b.acpSessionId);
          }
          if (b.modelId && !this.selectedModelByPair.has(pair)) {
            this.selectedModelByPair.set(pair, b.modelId);
          }
          if (b.reasoningEffort && !this.selectedEffortByPair.has(pair)) {
            this.selectedEffortByPair.set(pair, b.reasoningEffort);
          }
          if (b.modeId && !this.selectedModeByPair.has(pair)) {
            this.selectedModeByPair.set(pair, b.modeId);
          }
          if (b.permissionPolicy && !this.selectedPermissionByPair.has(pair)) {
            this.selectedPermissionByPair.set(pair, b.permissionPolicy);
          }
        }
      }
      syncTakeover();
      keepRowsVisible();
      pruneDeadBindings();
      this.syncSessionDerived();
      this.notify();
    },
    syncSessionDerived() {
      for (const view of this.sessions) {
        const session = view.session;
        if (!session || session.status === "closed") continue;
        if (Array.isArray(session.availableCommands)) {
          this.commandsBySession.set(session.id, session.availableCommands);
        }
        const pair = this.findPairByBoundSession(session.id);
        if (!pair) continue;
        if (session.usage) this.usageByPair.set(pair, session.usage);
        if (Array.isArray(session.plan)) this.planByPair.set(pair, session.plan);
      }
    },
    enqueue(pair, item) {
      const list = this.queueByPair.get(pair) || [];
      this.queueByPair.set(pair, [...list, item]);
      this.notify();
    },
    dequeue(pair, id) {
      const list = this.queueByPair.get(pair) || [];
      this.queueByPair.set(pair, list.filter((item) => item.id !== id));
      this.notify();
    },
    dismissNotice(pair, id) {
      const list = this.noticesByPair.get(pair) || [];
      this.noticesByPair.set(
        pair,
        list.filter((item) => item.id !== id)
      );
      this.notify();
    },
    bumpStats(pair, patch) {
      const prev = this.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
      this.statsByPair.set(pair, { ...prev, ...patch });
      this.notify();
    },
    async refreshState() {
      try {
        this.applySnapshot(await apiJson("/agent-mesh/api/state?lite=1"));
        this.clearErrors(tr("common.sourceLoadState"));
      } catch (error) {
        this.reportError(tr("common.sourceLoadState"), error, { retry: /* @__PURE__ */ __name(() => this.refreshState(), "retry") });
      }
    },
    /** Drops the server discovery cache, then re-reads state: a CLI installed a moment ago shows now. */
    async rediscoverAdapters() {
      const source = tr("settings.sourceRedetect");
      try {
        await apiJson("/agent-mesh/api/adapters/rediscover", { method: "POST" });
        this.clearErrors(source);
      } catch (error) {
        this.reportError(source, error, { retry: /* @__PURE__ */ __name(() => this.rediscoverAdapters(), "retry") });
        return;
      }
      await this.refreshState();
    },
    async refreshSkills(scope = "global", projectDir = "") {
      try {
        const params = new URLSearchParams({ scope });
        if (projectDir) params.set("projectDir", projectDir);
        this.skillsReport = await apiJson(
          `/agent-mesh/api/skills/status?${params.toString()}`
        );
        this.notify();
        this.clearErrors(tr("common.sourceLoadSkillState"));
      } catch (error) {
        this.reportError(tr("common.sourceLoadSkillState"), error, {
          retry: /* @__PURE__ */ __name(() => this.refreshSkills(scope, projectDir), "retry")
        });
      }
    },
    async probeAdapter(adapterId, cwd = "") {
      if (this.probingIds.has(adapterId)) return null;
      this.probingIds.add(adapterId);
      this.notify();
      const source = tr("common.sourceProbe", { adapter: displayAdapterName(adapterId) });
      try {
        const report = await apiJson(
          `/agent-mesh/api/adapters/${encodeURIComponent(adapterId)}/probe`,
          {
            method: "POST",
            body: JSON.stringify(cwd ? { cwd } : {})
          }
        );
        this.clearErrors(source);
        await this.refreshState();
        return report;
      } catch (error) {
        this.reportError(source, error, { retry: /* @__PURE__ */ __name(() => this.probeAdapter(adapterId, cwd), "retry") });
        return null;
      } finally {
        this.probingIds.delete(adapterId);
        this.notify();
      }
    },
    ensureProbed(adapterId) {
      if (!adapterId) return;
      const adapter = this.adapters.find((a) => a.id === adapterId);
      if (!adapter || !adapter.found || !adapter.enabled) return;
      if (adapter.capabilities || this.autoProbedOnce.has(adapterId)) return;
      this.autoProbedOnce.add(adapterId);
      void this.probeAdapter(adapterId);
    },
    findPairByBoundSession(acpSessionId) {
      for (const [pair, sid] of this.boundSessionByPair.entries()) {
        if (sid === acpSessionId) return pair;
      }
      return null;
    },
    clearBoundSession(acpSessionId) {
      if (!acpSessionId) return;
      for (const [pair, sid] of [...this.boundSessionByPair.entries()]) {
        if (sid === acpSessionId) this.boundSessionByPair.delete(pair);
      }
    },
    findDshSessionByAcpSession(acpSessionId) {
      if (!acpSessionId) return "";
      for (const [dshId, binding] of Object.entries(this.bindings)) {
        if (binding?.acpSessionId === acpSessionId) return dshId;
      }
      const pair = this.findPairByBoundSession(acpSessionId);
      if (pair) {
        const splitAt = pair.lastIndexOf(":");
        if (splitAt > 0) return pair.slice(0, splitAt);
      }
      return "";
    },
    targetFor(sessionId) {
      return this.targetBySession.get(sessionId) || "dsh";
    },
    isExternal(sessionId) {
      return this.targetBySession.has(sessionId);
    },
    externalIds() {
      const ids = [];
      for (const [id, adapterId] of this.targetBySession.entries()) {
        if (adapterId) ids.push(id);
      }
      return ids;
    },
    messageCount(sessionId) {
      let total = 0;
      for (const [pair, list] of this.messagesByPair.entries()) {
        if (pair.startsWith(`${sessionId}:`)) total += list.length;
      }
      return total;
    },
    getWorkspaceMode(key) {
      return this.workspaceModeByKey.get(key) || this.bindings[key]?.workspaceMode || this.settings?.defaultWorkspaceMode || "inherit";
    },
    setWorkspaceMode(key, mode) {
      this.workspaceModeByKey.set(key, mode);
      this.notify();
    },
    async setTarget(sessionId, adapterId, options = {}) {
      if (!sessionId || sessionId === "__hero__") return;
      if (adapterId === "dsh" && !options.takeover) {
        const binding = this.bindings[sessionId];
        const boundIds = collectAcpSessionsForDsh(sessionId);
        this.targetBySession.delete(sessionId);
        clearBoundPairsForDsh(sessionId);
        syncTakeover();
        this.notify();
        for (const acpId of boundIds) {
          const view = this.sessions.find((v) => v.session?.id === acpId);
          if (!this.sessionsLoaded || view && view.session?.status !== "closed") {
            await closeAcpSessionSafe(acpId, {
              worktree: Boolean(view?.worktree) || binding?.workspaceMode === "worktree"
            }).catch((error) => this.reportError(tr("common.sourceCloseSession"), error));
          }
        }
        try {
          await deleteBinding(sessionId);
        } catch (error) {
          this.reportError(tr("common.sourceUnbind"), error, { retry: /* @__PURE__ */ __name(() => deleteBinding(sessionId), "retry") });
        }
        if (this.sseState !== "open") await this.refreshState();
        return;
      }
      markDshSessionTouched(sessionId);
      const cwd = resolveSessionCwd(appCtx, sessionId);
      this.targetBySession.set(sessionId, adapterId);
      syncTakeover();
      this.notify();
      if (this.getWorkspaceMode(sessionId) === "inherit") this.prewarmAgent(adapterId, cwd);
      await persistBinding(sessionId, adapterId, {
        title: displayAdapterName(adapterId),
        cwd,
        workspaceMode: this.getWorkspaceMode(sessionId)
      });
      if (this.sseState !== "open") await this.refreshState();
    }
  };
  var store = {
    adapters: [],
    settings: null,
    sessions: [],
    pendingApprovals: [],
    bindings: {},
    targetBySession: /* @__PURE__ */ new Map(),
    workspaceModeByKey: /* @__PURE__ */ new Map(),
    boundSessionByPair: /* @__PURE__ */ new Map(),
    messagesByPair: /* @__PURE__ */ new Map(),
    selectedModelByPair: /* @__PURE__ */ new Map(),
    selectedEffortByPair: /* @__PURE__ */ new Map(),
    selectedModeByPair: /* @__PURE__ */ new Map(),
    selectedPermissionByPair: /* @__PURE__ */ new Map(),
    busyPairs: /* @__PURE__ */ new Set(),
    diffByPair: /* @__PURE__ */ new Map(),
    probingIds: /* @__PURE__ */ new Set(),
    autoProbedOnce: /* @__PURE__ */ new Set(),
    prewarmedAt: /* @__PURE__ */ new Map(),
    nudgedIds: /* @__PURE__ */ new Set(),
    seenInList: /* @__PURE__ */ new Set(),
    recentlyCreatedDshIds: /* @__PURE__ */ new Map(),
    closingSessionIds: /* @__PURE__ */ new Set(),
    closingSwarmIds: /* @__PURE__ */ new Set(),
    deletingBindingIds: /* @__PURE__ */ new Set(),
    clearingBindingIds: /* @__PURE__ */ new Set(),
    sessionsLoaded: false,
    /**
     * ACP session id -> commands (skills included). Keyed by session, not pair: an
     * `available_commands_update` arrives right after `session/new`, before any DSH conversation
     * is bound, so a pair-keyed store drops the frame and the `/` menu stays empty.
     */
    commandsBySession: /* @__PURE__ */ new Map(),
    usageByPair: /* @__PURE__ */ new Map(),
    tokenTotalsByPair: /* @__PURE__ */ new Map(),
    planByPair: /* @__PURE__ */ new Map(),
    noticesByPair: /* @__PURE__ */ new Map(),
    queueByPair: /* @__PURE__ */ new Map(),
    statsByPair: /* @__PURE__ */ new Map(),
    splitSessionId: null,
    rightPaneMode: "chat",
    rightSwarmId: null,
    rightSwarmTab: "graph",
    rightInspectMember: null,
    memberFocusBySession: /* @__PURE__ */ new Map(),
    swarmDraftBySession: /* @__PURE__ */ new Map(),
    composerDrafts: /* @__PURE__ */ new Map(),
    heroAnchors: /* @__PURE__ */ new Map(),
    sessionFeedBySessionId: /* @__PURE__ */ new Map(),
    hydratedFeedSessions: /* @__PURE__ */ new Set(),
    memberVersionSelection: /* @__PURE__ */ new Map(),
    memberVersionTranscripts: /* @__PURE__ */ new Map(),
    memberVersionLoading: /* @__PURE__ */ new Set(),
    memberVersionErrors: /* @__PURE__ */ new Map(),
    transcriptsLoaded: false,
    transcriptsLoading: null,
    swarms: [],
    inbox: null,
    recovered: [],
    swarmWarnings: /* @__PURE__ */ new Map(),
    activityBySession: /* @__PURE__ */ new Map(),
    listeners: /* @__PURE__ */ new Set(),
    refCount: 0,
    es: null,
    toasts: [],
    sseState: "connecting",
    sseIssue: null,
    notifyTimer: null,
    notifyRaf: null,
    ...coreSlice,
    ...noticeSlice,
    ...transcriptSlice,
    ...swarmSlice,
    ...swarmViewSlice,
    ...sseSlice
  };
  bindSkillCatalogNotifier(() => store.notify());
  bindQuotaStore(store);
  function shallowEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!Object.is(a[i], b[i])) return false;
      }
      return true;
    }
    return false;
  }
  __name(shallowEqual, "shallowEqual");
  function useMeshStore(selector) {
    const [, setTick] = React.useState(0);
    const selRef = React.useRef(null);
    const prevRef = React.useRef(null);
    selRef.current = selector || null;
    const current = typeof selector === "function" ? selector(store) : store;
    prevRef.current = current;
    React.useEffect(
      () => store.subscribe(() => {
        if (typeof selRef.current === "function") {
          const next = selRef.current(store);
          if (shallowEqual(prevRef.current, next)) return;
          prevRef.current = next;
        }
        setTick((n) => n + 1);
      }),
      []
    );
    return current;
  }
  __name(useMeshStore, "useMeshStore");

  // packages/dsh-plugin-agent-mesh/ui/src/composer-draft.ts
  var FIELD_SELECTOR = 'textarea, [contenteditable="true"]';
  function isVisible(field) {
    const rect = field.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  __name(isVisible, "isVisible");
  function fieldText(field) {
    if (field instanceof HTMLTextAreaElement) return field.value;
    return field.innerText || field.textContent || "";
  }
  __name(fieldText, "fieldText");
  function readComposerDraft(start) {
    if (!start || typeof start.querySelectorAll !== "function") return "";
    for (let node = start; node; node = node.parentElement) {
      const field = Array.from(node.querySelectorAll(FIELD_SELECTOR)).find(isVisible);
      if (field) return fieldText(field);
    }
    return "";
  }
  __name(readComposerDraft, "readComposerDraft");
  function readComposerBar(start) {
    const rect = composerBox(start)?.getBoundingClientRect();
    return rect ? { top: rect.top, height: rect.height } : null;
  }
  __name(readComposerBar, "readComposerBar");
  function composerBox(start) {
    if (!start || typeof start.closest !== "function") return null;
    const bar = start.closest('[data-slot="conversation.composer.bar"]');
    if (!bar) return null;
    for (let box = bar; box; box = box.firstElementChild) {
      const rect = box.getBoundingClientRect();
      if (rect.height > 0) return box;
    }
    return null;
  }
  __name(composerBox, "composerBox");
  function focusEditorAtEnd(editor) {
    if (typeof window === "undefined") return;
    const selection = window.getSelection?.();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  __name(focusEditorAtEnd, "focusEditorAtEnd");

  // packages/dsh-plugin-agent-mesh/ui/src/theme.ts
  var STATUS_TONES = {
    idle: "ok",
    running: "warn",
    error: "err",
    closed: "muted",
    active: "ok",
    needs_attention: "warn",
    stopped: "muted",
    ready: "ok",
    disabled: "warn",
    missing: "warn",
    paused: "warn",
    spawning: "warn",
    queued: "warn",
    working: "warn",
    waiting: "muted",
    proposed: "muted",
    failed: "err",
    killed: "muted"
  };
  var STATUS_LABELS = {
    get idle() {
      return tr("common.statusIdle");
    },
    get running() {
      return tr("common.statusRunning");
    },
    get error() {
      return tr("common.statusError");
    },
    get closed() {
      return tr("common.statusClosed");
    },
    get active() {
      return tr("common.statusActive");
    },
    get needs_attention() {
      return tr("common.statusNeedsAttention");
    },
    get stopped() {
      return tr("common.statusStopped");
    },
    get ready() {
      return tr("common.statusReady");
    },
    get disabled() {
      return tr("common.statusDisabled");
    },
    get missing() {
      return tr("common.statusMissing");
    },
    get paused() {
      return tr("common.statusPaused");
    },
    get spawning() {
      return tr("common.statusSpawning");
    },
    get queued() {
      return tr("common.statusQueued");
    },
    get working() {
      return tr("common.statusWorking");
    },
    get waiting() {
      return tr("common.statusWaiting");
    },
    get proposed() {
      return tr("common.statusProposed");
    },
    get failed() {
      return tr("common.statusFailed");
    },
    get killed() {
      return tr("common.statusKilled");
    }
  };
  function sseDownText() {
    return tr("common.sseDownLong");
  }
  __name(sseDownText, "sseDownText");
  var RIGHT_TAB_ID = "agent-mesh-chat";
  var BOARD_PANEL_KEY = "agent-mesh";
  var MODE_LABELS = {
    get default() {
      return tr("common.modeDefault");
    },
    get auto() {
      return tr("common.modeAuto");
    },
    get plan() {
      return tr("common.modePlan");
    },
    get "accept-edits"() {
      return tr("common.modeAcceptEdits");
    },
    get acceptedits() {
      return tr("common.modeAcceptEdits");
    },
    get dontask() {
      return tr("common.modeDontAsk");
    },
    get yolo() {
      return tr("common.modeFullAccess");
    },
    get bypass() {
      return tr("common.modeFullAccess");
    },
    get "bypass-permissions"() {
      return tr("common.modeFullAccess");
    },
    get bypasspermissions() {
      return tr("common.modeFullAccess");
    },
    get "full-access"() {
      return tr("common.modeFullAccess");
    },
    get full_access() {
      return tr("common.modeFullAccess");
    },
    get "read-only"() {
      return tr("common.modeReadOnly");
    },
    get readonly() {
      return tr("common.modeReadOnly");
    },
    get architect() {
      return tr("common.modeArchitect");
    },
    get ask() {
      return tr("common.modeAsk");
    }
  };
  var PERMISSION_POLICY_OPTIONS = [
    {
      id: "auto_allow",
      get label() {
        return tr("common.modeFullAccess");
      },
      get shortLabel() {
        return tr("common.policyAutoAllowShort");
      },
      get desc() {
        return tr("common.policyAutoAllowDesc");
      }
    },
    {
      id: "ask_user",
      get label() {
        return tr("common.policyAskUser");
      },
      get shortLabel() {
        return tr("common.modeAsk");
      },
      get desc() {
        return tr("common.policyAskUserDesc");
      }
    },
    {
      id: "read_only",
      get label() {
        return tr("common.policyReadOnly");
      },
      get shortLabel() {
        return tr("common.policyReadOnlyShort");
      },
      get desc() {
        return tr("common.policyReadOnlyDesc");
      }
    },
    {
      id: "deny_all",
      get label() {
        return tr("common.policyDenyAll");
      },
      get shortLabel() {
        return tr("common.policyDenyAll");
      },
      get desc() {
        return tr("common.policyDenyAllDesc");
      }
    }
  ];
  var EFFORT_LABELS = {
    get off() {
      return tr("common.effortOff");
    },
    get none() {
      return tr("common.effortOff");
    },
    get minimal() {
      return tr("common.effortMinimal");
    },
    get low() {
      return tr("common.effortLow");
    },
    get medium() {
      return tr("common.effortMedium");
    },
    get high() {
      return tr("common.effortHigh");
    },
    get max() {
      return tr("common.effortMax");
    },
    get xhigh() {
      return tr("common.effortXhigh");
    }
  };
  function cssTemplate() {
    const CSS = `
:root,.am-root{--am-radius-xs:6px;--am-radius-sm:8px;--am-radius-md:12px;--am-radius-lg:16px;--am-radius-pill:999px;--am-space-1:4px;--am-space-2:6px;--am-space-3:8px;--am-space-4:10px;--am-space-5:12px;--am-space-6:16px;--am-space-7:20px}
body,.am-root{--am-font-base:var(--dsh-content-font-size,14px);--am-font-delta:calc(var(--am-font-base) - 14px);--am-code-base:var(--dsh-code-font-size,11px);--am-code-delta:calc(var(--am-code-base) - 11px);--am-font-code:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);--am-text-2xs:clamp(9px,calc(10px + var(--am-font-delta) * 0.5),14px);--am-text-xs:clamp(10px,calc(11px + var(--am-font-delta) * 0.75),17px);--am-text-sm:clamp(10px,calc(12px + var(--am-font-delta)),20px);--am-text-md:var(--dsh-content-font-size-secondary,clamp(10px,calc(13px + var(--am-font-delta)),20px));--am-text-lg:var(--am-font-base);--am-text-xl:calc(16px + var(--am-font-delta));--am-text-code:calc(12px + var(--am-code-delta));--am-text-code-block:var(--am-code-base)}
.am-root{font-family:var(--dsw-font-family-sans,inherit);color:var(--dsw-alias-label-primary,#111827)}
body .am-root{font-family:var(--dsw-font-family,var(--dsw-font-family-sans,inherit))}
body{
  --am-fill-subtle:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));
  --am-fill-strong:var(--dsw-alias-interactive-bg-active,rgba(128,128,128,.2));
  --am-accent:var(--dsw-alias-state-business-primary,#4d6bfe);
  --am-accent-tint:var(--dsw-alias-state-business-tertiary,rgba(77,107,254,.12));
  --am-ok:#15803d;
  --am-ok-dot:var(--dsw-alias-state-success-primary,#22c55e);
  --am-ok-tint:var(--dsw-alias-state-success-tertiary,rgba(34,197,94,.12));
  --am-warn:#b45309;
  --am-warn-dot:var(--dsw-alias-state-warn-primary,#f59e0b);
  --am-warn-tint:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.12));
  --am-danger:var(--dsw-alias-state-error-primary,#dc2626);
  --am-danger-dot:var(--dsw-alias-state-error-secondary,#ef4444);
  --am-danger-tint:color-mix(in srgb,var(--am-danger) 12%,transparent);
  --am-shadow-float:0 8px 28px var(--dsw-alias-bg-mask-2,rgba(0,0,0,.12));
}
body[data-ds-dark-theme]{
  --am-ok:var(--dsw-static-green-400,#4ed17e);
  --am-warn:var(--dsw-static-amber-400,#f7ad31);
  --am-danger:var(--dsw-alias-state-error-primary,#f25a5a);
}
.am-root button,.am-root select,.am-root textarea,.am-root input,.am-inline-tools,.am-inline-tools button,.am-menu,.am-menu button,.am-cfg-card,.am-cfg-card button{font-family:inherit}
.am-inline-tools{display:inline-flex;align-items:center;gap:2px;font-family:var(--dsw-font-family,var(--dsw-font-family-sans,inherit))}
.am-inline-tools[data-compact="true"] :is(.am-switch-label,.am-ws-label,.am-switch-caret){display:none}
.am-inline-tools[data-compact="true"] :is(.am-switch,.am-tool-btn){width:28px;padding:0;justify-content:center}
.am-logo-fallback{display:inline-flex;align-items:center;justify-content:center;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-weight:600;flex:none}

/* takeover: one transcript + one composer, replacing the resident composer */
.am-mesh{box-sizing:border-box;display:flex;flex-direction:column;gap:var(--am-space-4);width:min(calc(var(--dsh-chat-content-width,720px) + 32px),calc(100% - 16px));margin:0 auto;height:calc(var(--dsh-conversation-viewport-height,70vh) - 20px);min-height:320px}
/* The composer takeover is a whole conversation, not a composer card. Fill the
   host scrollport from the top and scroll only the transcript; otherwise the
   sticky composer seat keeps its content height, docks at the bottom, and
   leaves the first message halfway down the column. The hero (blank) card is
   excluded so picking an Agent still lands exactly on the resident composer.
   DSH renders [data-slot="conversation.session"] with an inline
   style="display: contents", so !important is required to take its
   .viewArea (flex: 1 0 auto) out of the flex column; without it, the empty
   native viewArea steals half the vertical space above the takeover. */
[data-conversation-content] [data-conversation-scroll]:has(> [data-composer-seat] .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)){justify-content:flex-start;overflow-y:hidden}
[data-conversation-content] [data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)){position:relative;bottom:auto;flex:1 1 auto;min-height:0;margin-top:0;background:none}
[data-conversation-content] [data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane){flex:1 1 auto;height:auto;min-height:0;margin-top:0;padding-top:12px;padding-bottom:0}
.am-mesh-focus > .am-empty-card{margin:auto 0}
.am-focus-empty{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;justify-content:center}
[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) [data-slot="conversation.session"]{display:none !important}
 /* A blank conversation is the composer alone, so switching Agent never moves the box. */
 .am-mesh-blank{height:auto;min-height:0;gap:0;width:min(var(--dsh-composer-card-max-width,912px),100%)}
 .am-mesh-blank > *:not(.am-composer){display:none}
   /* The host hides its own composer bar behind data-chain-overlay-fallback while a takeover is
      elected. A blank conversation keeps that hero chrome (logo, workspace row, plugin options)
      and drops only the input card, so the takeover composer sits exactly where the card was.
      The bar stays mounted (it keeps the draft), merely hidden; the stack keeps its 32px foot
      padding, so the card is pulled back by the 24px the missing bar left behind. */
  [data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents !important}
  [data-conversation-content]:has(.am-mesh-blank) [data-slot="conversation.composer.bar"]{display:none !important}
  [data-conversation-content][data-content-phase="hero"]:has(.am-mesh-blank) .am-mesh-blank{margin-top:-24px;padding-bottom:32px;width:min(calc(var(--dsh-composer-card-max-width,912px) + 2 * var(--dsh-composer-side-clearance,8px)),100%)}
.am-mesh-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);padding:0 var(--am-space-1);min-height:26px}
.am-mesh-id{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-id .am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* left main conversation focused on one swarm member */
.am-focus-bar{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;padding:8px 11px;border-radius:var(--am-radius-md);border:0.5px solid color-mix(in srgb,var(--am-accent) 38%,transparent);background:var(--am-accent-tint);font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);flex:none}
.am-focus-main{display:flex;align-items:center;gap:var(--am-space-3);min-width:0;flex:1 1 220px}
.am-focus-face{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:none;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-base,#fff);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));overflow:hidden}
.am-focus-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.am-focus-title{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:600;min-width:0}
.am-focus-meta{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-focus-composer{flex:none;margin-top:auto}
.am-focus-composer-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 14px 5px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));min-width:0}
.am-focus-composer-route{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;overflow:hidden}
.am-focus-input{min-height:44px;font-family:inherit}
.am-focus-input:disabled{opacity:.65;cursor:not-allowed}
.am-focus-bar-left{min-width:0;flex:1 1 auto}
.am-focus-route-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px 0 6px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;white-space:nowrap;flex:none}
.am-focus-route-pill[data-gate="blocked"]{border-color:color-mix(in srgb,var(--am-danger) 45%,transparent);color:var(--am-danger)}
.am-focus-feedback{font-size:var(--am-text-xs);line-height:1.4;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.am-focus-feedback[data-gate="queued"]{color:var(--am-accent)}
.am-focus-feedback[data-gate="blocked"]{color:var(--am-danger)}
.am-skill-project-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.am-skill-project-bar .am-select,.am-skill-project-bar .am-input{flex:1 1 220px;min-width:180px}
.am-skill-sync-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-skill-sync-strip{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.am-skill-sync-pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;white-space:nowrap}
.am-skill-sync-pill[data-tone="ok"]{color:var(--am-ok);background:var(--am-ok-tint);border-color:color-mix(in srgb,var(--am-ok-dot) 32%,transparent)}
.am-skill-sync-pill[data-tone="warn"]{color:var(--am-warn);background:var(--am-warn-tint);border-color:color-mix(in srgb,var(--am-warn) 35%,transparent)}
.am-skill-sync-pill[data-tone="err"]{color:var(--am-danger);background:var(--am-danger-tint);border-color:color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-skill-sync-alerts{display:flex;flex-direction:column;gap:3px;padding:7px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-warn) 38%,transparent);background:var(--am-warn-tint);font-size:var(--am-text-xs);color:var(--am-warn);min-width:0}
.am-skill-sync-entry{white-space:nowrap}
.am-skill-sync-entry[data-state="conflict"]{color:var(--am-danger);font-weight:600}
.am-skill-sync-entry[data-state="missing"],.am-skill-sync-entry[data-state="dangling"]{color:var(--am-warn);font-weight:500}
.am-skill-sync-entry[data-state="redundant"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-skill-agent-tabs{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.am-skill-agent-tab{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);font-weight:500;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,color .12s}
.am-skill-agent-tab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-skill-agent-tab[data-active="true"]{background:var(--am-accent-tint);border-color:color-mix(in srgb,var(--am-accent) 45%,transparent);color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-skill-count{font-size:var(--am-text-xs);font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#6b7280);padding:0 5px;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle)}
.am-skill-agent-tab[data-active="true"] .am-skill-count{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827)}
.am-skill-panel{display:flex;flex-direction:column;gap:12px;min-width:0;overflow:hidden;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-elevated,rgba(127,127,127,.03))}
.am-skill-panel-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;min-width:0}
.am-skill-panel-id{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;flex:1 1 260px}
.am-skill-search-wrap{display:inline-flex;align-items:center;gap:6px;flex:0 1 280px;min-width:180px}
.am-skill-search{width:100%;min-width:0}
.am-skill-cat-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.am-skill-cat-pill{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:transparent;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.am-skill-cat-pill:hover{background:var(--am-fill-subtle);color:var(--dsw-alias-label-primary,#111827)}
.am-skill-cat-pill[data-active="true"]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#fff)}
.am-skill-groups{display:flex;flex-direction:column;gap:14px;min-width:0}
.am-skill-group{display:flex;flex-direction:column;gap:6px;min-width:0}
.am-skill-group-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0;padding:0 2px}
.am-skill-group-title{font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-skill-group-hint{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-skill-list{width:100%;min-width:0;border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));border-radius:var(--am-radius-sm);overflow:hidden;background:var(--dsw-alias-bg-base,transparent)}
.am-skill-row{display:flex;align-items:center;gap:10px;min-width:0;padding:7px 10px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14))}
.am-skill-row:first-child{border-top:0}
.am-skill-row:hover{background:var(--am-fill-subtle)}
.am-skill-name{font-family:var(--am-font-code);font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-primary,#111827);flex:0 1 260px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-skill-ns{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-skill-desc{font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);flex:1 1 240px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-skill-meta{display:inline-flex;align-items:center;gap:6px;flex:none}
/* folded system prompt wrappers: compact summary by default, original text on demand */
.am-sys-wrap{display:flex;flex-direction:column;margin:6px 0;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--am-fill-subtle);overflow:hidden}
.am-sys-wrap-head{display:flex;align-items:center;min-width:0}
.am-sys-wrap-toggle{display:flex;align-items:center;gap:6px;width:100%;min-width:0;padding:6px 10px;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-size:var(--am-text-xs);line-height:1.4;text-align:left;cursor:pointer}
.am-sys-wrap-toggle:hover{background:var(--am-fill-strong)}
.am-sys-wrap-caret{flex:none}
.am-sys-wrap-title{font-weight:600;white-space:nowrap}
.am-sys-wrap-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-sys-wrap-action{margin-left:auto;flex:none;text-decoration:underline}
.am-sys-wrap-raw{margin:0;padding:8px 10px 10px;max-height:240px;overflow:auto;white-space:pre-wrap;word-break:break-word;border-top:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-secondary,#4b5563);font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.5}
.am-sys-wrap-text{white-space:pre-wrap}
.am-mesh-body{flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain;display:flex;flex-direction:column;gap:var(--am-space-7);padding:4px 6px 10px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26)) transparent}
.am-mesh-body::-webkit-scrollbar{width:8px;height:8px}
.am-mesh-body::-webkit-scrollbar-thumb{border:2px solid transparent;background-clip:content-box;border-radius:var(--am-radius-pill);background-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26))}
.am-mesh-body::-webkit-scrollbar-thumb:hover{background-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.42))}
.am-empty-state{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--am-space-3);margin:auto;padding:36px 20px;text-align:center;animation:am-fade-in .3s ease-out}
.am-empty-face{display:inline-flex;margin-bottom:2px}
.am-empty-title{font-size:var(--am-text-lg);font-weight:600;color:var(--dsw-alias-label-primary,#111827)}
.am-empty-hint{max-width:340px;font-size:var(--am-text-sm);line-height:1.6;color:var(--dsw-alias-label-tertiary,#6b7280)}

.am-msg{font-size:var(--am-text-lg);line-height:1.65;word-break:break-word}
.am-msg.user{position:relative;align-self:flex-end;max-width:min(76%,560px);padding:9px 14px;border-radius:16px 16px 5px 16px;background:rgba(128,128,128,.14);background:var(--am-fill-subtle);color:var(--dsw-alias-label-primary,#111827);white-space:pre-wrap;transition:background .16s ease}
.am-msg.user:hover{background:rgba(128,128,128,.22);background:color-mix(in srgb,var(--dsw-alias-label-primary,#111827) 10%,transparent)}
.am-msg-actions{display:flex;justify-content:flex-end;gap:4px;margin-top:4px;opacity:0;transition:opacity .12s}
.am-msg.user:hover .am-msg-actions,.am-msg.user:focus-within .am-msg-actions{opacity:1}
.am-msg-action-btn{border:0;background:transparent;padding:1px 6px;border-radius:var(--am-radius-xs);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:inherit;font-size:var(--am-text-2xs);font-weight:500;cursor:pointer}
.am-msg-action-btn:hover{background:var(--am-fill-strong);color:var(--dsw-alias-label-primary,#111827)}
.am-msg.assistant{position:relative;max-width:100%;color:var(--dsw-alias-label-primary,#111827);display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:var(--am-space-4);align-items:start}
.am-msg.error{font-size:var(--am-text-sm);color:var(--am-danger);padding:2px 4px}
.am-md p{margin:0 0 9px}
.am-md p:last-child{margin-bottom:0}
.am-md h1,.am-md h2,.am-md h3,.am-md h4,.am-md h5,.am-md h6{margin:12px 0 6px;font-weight:600;line-height:1.35}
.am-md h1{font-size:1.25em}
.am-md h2{font-size:1.12em}
.am-md h3{font-size:1.04em}
.am-md h1:first-child,.am-md h2:first-child,.am-md h3:first-child{margin-top:0}
.am-md hr{margin:10px 0;border:0;border-top:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-md ul,.am-md ol{margin:0 0 9px;padding-left:20px}
.am-md ul:last-child,.am-md ol:last-child{margin-bottom:0}
.am-md li{margin:2px 0}
.am-md blockquote{margin:0 0 9px;padding:2px 0 2px 10px;border-left:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-md strong{font-weight:600}
.am-md code{padding:1px 5px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);font-family:var(--am-font-code);font-size:var(--am-text-code);line-height:1.45}
.am-md pre{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);background:var(--am-fill-subtle);overflow:auto}
.am-md pre code{padding:0;background:transparent;font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.55}
.am-md a{color:inherit;text-decoration:underline}
.am-md-host{min-width:0;overflow-wrap:anywhere;white-space:normal}
.am-msg.assistant .am-md-host{overflow-wrap:anywhere}
.am-think{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-think-toggle{border:0;background:transparent;padding:0;color:inherit;font-weight:500;font-size:var(--am-text-sm);cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-1)}
.am-think-body{margin-top:4px;padding:var(--am-space-2) var(--am-space-4);border-left:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));white-space:pre-wrap;font-size:var(--am-text-sm)}
.am-tool{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);font-family:var(--am-font-code);padding:1px 2px}
.am-tool[data-status="failed"],.am-tool[data-status="error"]{color:var(--am-danger)}

.am-composer,.am-composer *,.am-status-row{box-sizing:border-box}
.am-page,.am-page *,.am-board,.am-board *{box-sizing:border-box}
.am-composer{position:relative;container-type:inline-size;container-name:am-composer;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:28px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));padding:8px 0 0;display:flex;flex-direction:column;gap:12px;box-shadow:0 2px 12px rgba(0,0,0,.04)}
.am-composer > .am-attach-row,.am-composer > .am-queue,.am-composer > .am-error-inline{padding:0 14px}
.am-textarea{width:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-lg);line-height:calc(24px + var(--am-font-delta,0px));resize:none;outline:none;min-height:36px;max-height:var(--dsh-composer-text-max-height,336px);padding:4px 14px 0;overflow-y:auto}
.am-bar{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:nowrap;padding:0 var(--am-space-5) var(--am-space-3);min-height:42px}
.am-bar > .am-ctrl-group{flex-wrap:nowrap;min-width:0;flex:1 1 0}
.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}
[data-role="model-switch"]{min-width:0;flex:0 1 auto}
[data-role="model-trigger"]{min-width:0;max-width:100%;overflow:hidden}
.am-model-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-status-row{display:flex;align-items:center;justify-content:center;gap:var(--am-space-5);min-height:24px;padding:0 var(--am-space-6) var(--am-space-1);margin-top:-4px}
.am-ctrl-group{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-1)}
.am-ghost-select{height:26px;max-width:144px;min-width:0;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;outline:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-ghost-select:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-ghost-input{height:26px;width:150px;flex:0 1 auto;padding:0 var(--am-space-2);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);outline:none}
.am-ghost-input::placeholder{color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-send-circle{width:32px;height:32px;border-radius:var(--am-radius-pill);corner-shape:round;border:0;background:var(--dsw-alias-button-info-fill,#4d6bfe);color:var(--dsw-alias-label-on-color,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex:none;transition:background-color 100ms ease}
.am-send-circle:hover:not(:disabled){background:var(--dsw-alias-button-info-hover,#3b5bfc)}
.am-send-circle:disabled{opacity:.4;cursor:default}
.am-send-circle[data-sending="true"]:disabled{opacity:1;cursor:progress}
.am-send-spinner{animation:am-spin 800ms linear infinite}

.am-btn{height:28px;padding:0 11px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none}
.am-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-btn:disabled{opacity:.45;cursor:not-allowed}
.am-btn[data-on="true"]{background:var(--am-fill-strong);border-color:var(--dsw-alias-label-secondary,#4b5563);color:var(--dsw-alias-label-primary,#111827)}
.am-btn.primary{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-btn.primary:hover:not(:disabled){opacity:.88;background:var(--dsw-alias-label-primary,#111827)}
.am-btn.tiny{height:24px;padding:0 var(--am-space-3);font-size:var(--am-text-sm);border-radius:var(--am-radius-xs)}
.am-btn.danger{color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-tool-btn{height:26px;padding:0 8px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap;flex:none;transition:background .12s,color .12s}
.am-tool-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn[data-on="true"]{background:var(--am-fill-strong);color:var(--dsw-alias-label-primary,#111827)}
.am-tool-btn:disabled{opacity:.45;cursor:not-allowed}
.am-tool-btn.icon-only{width:26px;padding:0;justify-content:center}
.am-cfg-trigger-effort{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400}
.am-cfg-card{position:absolute;left:0;bottom:calc(100% + 8px);z-index:42;min-width:252px;width:max-content;max-width:320px;padding:6px;border-radius:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 10px 30px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:2px}
.am-cfg-card[data-open="down"]{bottom:auto;top:calc(100% + 8px)}
.am-cfg-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;min-height:36px;padding:6px 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;cursor:pointer;text-align:left;white-space:nowrap}
.am-cfg-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-cfg-val{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;font-size:var(--am-text-sm);max-width:168px;overflow:hidden;text-overflow:ellipsis}
.am-cfg-subhead{display:flex;align-items:center;gap:6px;padding:3px 4px 6px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));margin-bottom:2px;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-cfg-back{display:inline-flex;align-items:center;gap:3px;border:0;background:transparent;padding:2px 6px;border-radius:var(--am-radius-xs);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);cursor:pointer}
.am-cfg-back:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-cfg-list{display:flex;flex-direction:column;gap:1px;max-height:240px;overflow-y:auto}
.am-cfg-group{padding:6px 10px 2px;font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-cfg-opt{display:flex;align-items:flex-start;gap:8px;width:100%;padding:7px 10px;border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);cursor:pointer;text-align:left}
.am-cfg-opt:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}
.am-cfg-opt[data-active="true"]{background:var(--am-fill-strong)}
.am-cfg-opt:disabled{opacity:.45;cursor:not-allowed}
.am-cfg-opt:disabled:hover{background:transparent}
.am-cfg-opt-icon{margin-top:2px;color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-cfg-opt-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.am-cfg-opt-title{font-weight:500;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-cfg-opt-desc{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);line-height:1.35;white-space:normal}
.am-dot{width:7px;height:7px;border-radius:var(--am-radius-pill);display:inline-block;flex:none;background:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-dot.ok{background:var(--am-ok-dot)}
.am-dot.warn{background:var(--am-warn-dot)}
.am-dot.err{background:var(--am-danger-dot)}
.am-notice{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-empty-card{width:100%;padding:28px 20px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent);text-align:center;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-mono{font-family:var(--am-font-code);font-size:var(--am-text-code);color:var(--dsw-alias-label-tertiary,#6b7280);word-break:break-all;overflow-wrap:anywhere}

/* single agent switcher (composer tool row) */
.am-switch-wrap{position:relative;display:inline-flex;flex:none}
.am-switch{height:26px;padding:0 var(--am-space-3);border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-family:inherit;font-weight:500;font-size:var(--am-text-sm);line-height:1;cursor:pointer;display:inline-flex;align-items:center;gap:var(--am-space-2);white-space:nowrap;flex:none}
.am-switch:has(> .am-mascot){height:36px;gap:8px;font-size:14px}
.am-menu-item:has(> .am-mascot){height:40px}
.am-switch:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,#111827)}
.am-switch-caret{font-size:var(--am-text-xs);opacity:.6}
.am-menu{position:absolute;left:0;bottom:calc(100% + 6px);z-index:40;min-width:200px;width:max-content;max-width:280px;padding:var(--am-space-2);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.16);display:flex;flex-direction:column;gap:2px}
.am-menu[data-open="down"]{bottom:auto;top:calc(100% + 6px)}
.am-menu-item{display:flex;align-items:center;gap:var(--am-space-3);width:100%;height:34px;padding:0 10px;border:0;border-radius:var(--am-radius-sm);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-weight:500;font-size:var(--am-text-sm);cursor:pointer;text-align:left;white-space:nowrap;transition:background .1s}
.am-menu-item:hover{background:rgba(128,128,128,.11)}
.am-menu-item[data-active="true"]{background:var(--am-accent-tint);box-shadow:inset 2px 0 0 var(--am-accent)}
.am-menu-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-menu-check{margin-left:auto;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);flex:none}
.am-menu-danger{color:var(--am-danger)}
.am-menu-item .am-menu-hint{margin-left:auto;font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-pop-item .am-menu-hint{margin-left:auto;flex:1 1 auto;min-width:0;font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
.am-pop-cmd-name{flex:0 0 auto;max-width:48%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:inherit;font-size:inherit;line-height:1.45;font-weight:400}
.am-pop-cmd-arg{flex:none;white-space:nowrap;font-family:inherit;font-size:var(--am-text-sm);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-pop-cmd-hint{flex:1 1 auto;min-width:0;font-size:var(--am-text-sm);line-height:1.4;font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
.am-pop-mention-label{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-interject-btn{height:28px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-accent) 42%,transparent);background:var(--am-accent-tint);color:var(--am-accent);font-family:inherit;font-size:var(--am-text-xs);font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;flex:none;transition:background .12s,border-color .12s}
.am-interject-btn:hover:not(:disabled){background:color-mix(in srgb,var(--am-accent) 18%,transparent);border-color:var(--am-accent)}
.am-interject-btn:disabled{opacity:.45;cursor:not-allowed}
.am-menu-sep{height:0.5px;margin:4px 2px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.18))}
.am-check{display:flex;align-items:center;gap:var(--am-space-2);padding:5px 8px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;user-select:none;white-space:nowrap}

.am-approval-list{display:flex;flex-direction:column;gap:6px}
.am-approval-row{border:0.5px solid color-mix(in srgb,var(--am-warn) 55%,transparent);border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);background:var(--am-warn-tint);display:flex;flex-direction:column;gap:6px;font-size:var(--am-text-sm);min-width:0}
.am-approval-head{display:flex;align-items:center;gap:6px;min-width:0}
.am-approval-agent{font-weight:600;white-space:nowrap;flex:none}
.am-approval-kind{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--am-radius-xs);background:color-mix(in srgb,var(--am-warn) 16%,transparent);color:var(--am-warn);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap;flex:none}
.am-approval-summary{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,#111827)}
.am-approval-toggle{border:0;background:transparent;padding:2px 4px;color:var(--am-warn);font-size:var(--am-text-xs);font-weight:600;cursor:pointer;white-space:nowrap;flex:none}
.am-approval-toggle:hover{text-decoration:underline}
.am-approval-detail{margin:0;padding:8px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-warn) 35%,transparent);background:var(--dsw-alias-bg-base,#fff);font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.45;max-height:160px;overflow:auto;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary,#111827)}
.am-approval-actions{justify-content:flex-end}
.am-diff-box{margin:0;padding:var(--am-space-4) var(--am-space-5);border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));background:var(--am-fill-subtle);font-family:var(--am-font-code);font-size:var(--am-text-code-block);line-height:1.45;max-height:220px;overflow:auto;white-space:pre-wrap}

/* board / settings */
.am-page{width:100%;max-width:780px;min-width:0;padding:8px 0 36px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-board-scroll{width:100%;height:100%;max-height:100vh;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-gutter:stable;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26)) transparent}
.am-board-scroll::-webkit-scrollbar{width:8px;height:8px}
.am-board-scroll::-webkit-scrollbar-thumb{border:2px solid transparent;background-clip:content-box;border-radius:var(--am-radius-pill);background-color:var(--dsw-alias-border-l2,rgba(128,128,128,.26))}
.am-board-scroll::-webkit-scrollbar-thumb:hover{background-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.42))}
.am-board{width:100%;max-width:1080px;min-width:0;margin:0 auto;padding:24px 28px 48px;display:flex;flex-direction:column;gap:18px;color:var(--dsw-alias-label-primary,#111827)}
.am-page > *,.am-board > *{width:100%;min-width:0}
.am-head-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);width:100%;min-width:0}
.am-head-row > div:first-child{min-width:0;flex:1 1 220px}
.am-h1{margin:0;font-size:var(--am-text-xl);font-weight:600;line-height:1.4}
.am-sub{margin:4px 0 0;font-size:var(--am-text-md);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-tabs{display:flex;flex-wrap:wrap;gap:22px;width:100%;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));margin-top:2px}
.am-tab{position:relative;border:0;background:transparent;padding:7px 1px 9px;font-weight:500;font-size:var(--am-text-md);line-height:1.45;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;white-space:nowrap}
.am-tab:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-tab[data-active=true]{color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-tab[data-active=true]::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:var(--am-radius-xs) var(--am-radius-xs) 0 0;background:var(--dsw-alias-label-primary,#111827)}
.am-group-title{margin:0 0 8px;font-size:var(--am-text-sm);font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-list{width:100%;min-width:0;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-md);overflow:hidden;background:var(--dsw-alias-bg-layer-1,transparent)}
.am-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-4);padding:12px 14px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-row:first-child{border-top:0}
.am-row-main{display:flex;align-items:center;gap:var(--am-space-4);min-width:0;flex:1 1 200px}
.am-row-text{min-width:0;flex:1 1 180px}
.am-row-title{display:flex;align-items:center;gap:var(--am-space-2);font-size:var(--am-text-md);font-weight:500;color:var(--dsw-alias-label-primary,#111827)}
.am-row-hint{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-row-actions{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-3);flex:none}
.am-row > .am-select,.am-row > .am-input{width:220px;max-width:100%;flex:none}
.am-switch-toggle{position:relative;width:32px;height:18px;border-radius:var(--am-radius-pill);border:0;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));cursor:pointer;padding:2px;transition:background .15s;flex:none}
.am-switch-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827)}
.am-switch-knob{display:block;width:14px;height:14px;border-radius:var(--am-radius-pill);background:var(--dsw-alias-bg-base,#fff);transition:transform .15s}
.am-switch-toggle[data-on=true] .am-switch-knob{transform:translateX(14px)}
.am-footer-bar{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:var(--am-space-3);width:100%}

/* agent gallery & profile drawer */
.am-roster{display:flex;flex-direction:column;gap:14px;width:100%;min-width:0}
.am-agent-toolbar{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-4);flex-wrap:wrap;width:100%}
.am-discovery{display:flex;flex-direction:column;gap:10px;width:100%;padding:14px 16px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);background:var(--dsw-alias-bg-layer-1,transparent);font-size:var(--am-text-sm)}
.am-discovery p{margin:0}
.am-discovery-list{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.am-discovery-item{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2);min-width:0}
.am-discovery-name{font-weight:600}
.am-discovery-note{flex:1 1 220px;min-width:0;color:var(--dsw-alias-label-tertiary,#6b7280);overflow-wrap:anywhere}
.am-mono-inline{font-family:var(--am-font-code);font-size:var(--am-text-code);padding:0 4px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);overflow-wrap:anywhere}
.am-agent-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(228px,1fr));gap:12px;width:100%;min-width:0}
.am-agent-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border-radius:var(--am-radius-lg);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);cursor:pointer;transition:border-color .15s,box-shadow .15s,transform .15s,opacity .15s}
.am-agent-card:hover{border-color:var(--dsw-alias-label-tertiary,rgba(128,128,128,.48));box-shadow:0 4px 14px rgba(0,0,0,.05)}
.am-agent-card[data-selected="true"]{border-color:var(--am-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--am-accent) 15%,transparent)}
.am-agent-card[data-disabled="true"]{opacity:.68}
.am-agent-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.am-agent-card-id{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 auto}
.am-agent-avatar{width:40px;height:40px;border-radius:var(--am-radius-pill);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));box-shadow:0 2px 6px rgba(0,0,0,.05);display:inline-flex;align-items:center;justify-content:center;flex:none}
.am-agent-card-title{font-size:var(--am-text-md);font-weight:600;color:var(--dsw-alias-label-primary,#111827);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-agent-card-sub{display:flex;align-items:center;gap:6px;margin-top:3px;min-width:0}
.am-agent-summary{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);padding:6px 9px;border-radius:var(--am-radius-sm);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-agent-caps{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.am-agent-card-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:4px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.14))}
.am-agent-more-btn{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:4px 2px;font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer}
.am-agent-more-btn:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-profile{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-lg);padding:18px;display:flex;flex-direction:column;gap:16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 4px 18px rgba(0,0,0,.04)}
.am-profile-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-5);flex-wrap:wrap}
.am-profile-id{display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 auto}
.am-profile-id > div{min-width:0}
.am-profile-name{margin:0;font-size:var(--am-text-xl);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-profile-meta{display:flex;align-items:center;gap:var(--am-space-3);flex-wrap:wrap;margin-top:3px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-profile-section{display:flex;flex-direction:column;gap:12px}
.am-profile .am-mono{padding:8px 10px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);font-size:var(--am-text-xs);line-height:1.45;min-width:0}
.am-adv-box{border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));padding-top:10px;display:flex;flex-direction:column;gap:10px}
.am-adv-toggle{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:2px 0;font-size:var(--am-text-sm);font-weight:500;color:var(--dsw-alias-label-tertiary,#6b7280);cursor:pointer;align-self:flex-start}
.am-adv-toggle:hover{color:var(--dsw-alias-label-primary,#111827)}
.am-adv-row{display:flex;align-items:center;gap:8px;width:100%}
.am-adv-row .am-input{flex:1 1 auto}
.am-save-badge{font-size:var(--am-text-xs);color:var(--am-ok);font-weight:500}
.am-pill{display:inline-flex;align-items:center;gap:var(--am-space-1);padding:2px 8px;border-radius:var(--am-radius-pill);font-size:var(--am-text-xs);font-weight:500;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-pill.ok{color:var(--am-ok);border-color:color-mix(in srgb,var(--am-ok) 35%,transparent)}
.am-pill.warn{color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 35%,transparent)}
.am-pill.err{color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-defaults{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--am-space-4);width:100%}
@media (max-width:560px){.am-defaults{grid-template-columns:1fr}}
.am-field{display:flex;flex-direction:column;gap:var(--am-space-1);min-width:0;width:100%;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-input,.am-select{height:30px;padding:0 9px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);outline:none;min-width:0}
.am-field > .am-input,.am-field > .am-select{width:100%;max-width:100%}
.am-input:disabled,.am-select:disabled{opacity:.6;cursor:not-allowed}
.am-input:focus,.am-select:focus{border-color:var(--dsw-alias-label-primary,#111827)}
.am-kv{display:grid;grid-template-columns:110px minmax(0,1fr);gap:var(--am-space-2) var(--am-space-5);font-size:var(--am-text-sm)}
.am-kv dt{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-kv dd{margin:0;color:var(--dsw-alias-label-secondary,#4b5563);word-break:break-all}
.am-row-logo{display:inline-flex;align-items:center;justify-content:center;margin-right:8px;flex:none;vertical-align:middle}

/* pixel mascot: which agent is answering */
.am-mascot{display:inline-block;flex:none;object-fit:contain;image-rendering:pixelated;vertical-align:middle}
/* Balance transparent margins on the original 64px portraits, without cropping. */
.am-mascot[data-portrait=antigravity]{scale:1.1}
.am-mascot[data-portrait=codex]{scale:1.04;translate:1.5% 2%}
.am-mascot[data-portrait=qoder]{scale:.94}
.am-composer-top{position:absolute;left:12px;top:-12px;display:inline-flex;align-items:center;gap:var(--am-space-2);height:24px;padding:0 9px 0 3px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);max-width:72%}
.am-composer-top .am-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400}
.am-msg.assistant .am-msg-body{flex:1;min-width:0;padding-top:1px}
.am-msg.assistant .am-md{overflow-wrap:anywhere}
.am-msg.user .am-attach-row{justify-content:flex-end;margin-top:6px}

/* attachments, mention/command menus, queue */
.am-attach-row{display:flex;flex-wrap:wrap;gap:var(--am-space-2)}
.am-chip{display:inline-flex;align-items:center;gap:var(--am-space-2);max-width:230px;height:24px;padding:0 5px 0 8px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-chip img{width:16px;height:16px;border-radius:var(--am-radius-xs);object-fit:cover;flex:none}
.am-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-chip-x{border:0;background:transparent;color:inherit;cursor:pointer;font-size:var(--am-text-sm);line-height:1;padding:0 2px}
.am-drop{outline:1.5px dashed var(--dsw-alias-label-tertiary,#9ca3af);outline-offset:3px}
.am-pop{position:absolute;left:8px;right:8px;bottom:calc(100% + 6px);z-index:46;max-height:230px;overflow-y:auto;overflow-x:hidden;padding:4px;border-radius:var(--am-radius-lg);border:0;background:var(--dsw-alias-bg-base,#fff);box-shadow:var(--dsw-elevation-prominent,0 0 0 .5px rgba(0,0,0,.04),0 3px 8px rgba(0,0,0,.04),0 12px 32px rgba(0,0,0,.12));display:flex;flex-direction:column;gap:0;font-family:var(--dsw-font-family,var(--dsw-font-family-sans,inherit))}
.am-pop-item{display:flex;align-items:center;gap:6px;width:100%;min-width:0;overflow:hidden;padding:6px 8px;min-height:34px;border:0;border-radius:var(--am-radius-md);background:transparent;color:var(--dsw-alias-label-primary,#111827);font-family:inherit;font-weight:400;font-size:var(--am-text-md);line-height:1.45;cursor:pointer;text-align:left;transition:background .1s}
.am-pop-item:hover{background:rgba(128,128,128,.11)}
.am-pop-item[data-active="true"]{background:var(--am-fill-subtle)}
.am-editor{position:relative;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;cursor:text}
.am-editor[data-empty="true"]::before{content:attr(data-placeholder);color:var(--dsw-alias-label-tertiary,#9ca3af);pointer-events:none;position:absolute;left:14px;right:14px;top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-mention-pill{display:inline-flex;align-items:center;gap:4px;min-height:22px;height:auto;padding:0 7px 0 6px;margin:0 2px;border-radius:var(--am-radius-pill);border:1px solid color-mix(in srgb,var(--am-accent) 30%,transparent);background:var(--am-accent-tint);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-md);font-weight:500;line-height:1.4;vertical-align:middle;user-select:none;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s,box-shadow .12s}
.am-mention-pill:hover{background:color-mix(in srgb,var(--am-accent) 16%,transparent);border-color:color-mix(in srgb,var(--am-accent) 46%,transparent)}
.am-mention-pill[data-open="true"]{border-color:var(--am-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--am-accent) 18%,transparent)}
.am-mention-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.10)}
.am-mention-pill[data-adapter="qoder"]:hover{background:rgba(42,219,92,.17);border-color:rgba(42,219,92,.52)}
.am-mention-pill[data-adapter="qoder"][data-open="true"]{border-color:#22c55e;box-shadow:0 0 0 2px rgba(42,219,92,.20)}
.am-mention-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.34);background:rgba(49,134,255,.10)}
.am-mention-pill[data-adapter="antigravity"]:hover{background:rgba(49,134,255,.16);border-color:rgba(49,134,255,.50)}
.am-mention-pill[data-adapter="antigravity"][data-open="true"]{border-color:#3186FF;box-shadow:0 0 0 2px rgba(49,134,255,.20)}
.am-mention-pill[data-adapter="minimax"]{border-color:rgba(235,44,107,.34);background:rgba(235,44,107,.10)}
.am-mention-pill[data-adapter="minimax"]:hover{background:rgba(235,44,107,.16);border-color:rgba(235,44,107,.50)}
.am-mention-pill[data-adapter="minimax"][data-open="true"]{border-color:#eb2c6b;box-shadow:0 0 0 2px rgba(235,44,107,.20)}
.am-mention-pill[data-kind="member"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--am-fill-subtle);cursor:default}
.am-mention-pill.in-msg{min-height:20px;height:auto;padding:0 6px 0 5px;font-size:var(--am-text-sm);line-height:1.35;vertical-align:middle;cursor:default}
.am-mention-meta{font-size:var(--am-text-xs);font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280);max-width:110px;overflow:hidden;text-overflow:ellipsis}
.am-mention-caret{font-size:var(--am-text-2xs);opacity:.65;margin-left:1px}
.am-pop-empty{padding:var(--am-space-2) var(--am-space-3);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-queue{display:flex;flex-direction:column;gap:var(--am-space-1)}
.am-queue-row{display:flex;align-items:center;gap:var(--am-space-3);padding:5px 8px;border-radius:var(--am-radius-md);border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.32));font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-queue-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* plan, notices, tool details, usage meter */
.am-plan{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-3) var(--am-space-4);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:5px}
.am-plan-head{display:flex;align-items:center;justify-content:space-between;gap:var(--am-space-3);width:100%;border:0;background:transparent;padding:0;font-weight:600;font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);cursor:pointer;text-align:left}
.am-plan-item{display:flex;align-items:flex-start;gap:var(--am-space-2);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-plan-item[data-status="completed"]{color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-notice-row{display:flex;align-items:flex-start;gap:var(--am-space-3);padding:6px 9px;border-radius:var(--am-radius-md);font-size:var(--am-text-sm);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));color:var(--dsw-alias-label-secondary,#4b5563)}
.am-notice-row[data-severity="error"]{border-color:color-mix(in srgb,var(--am-danger) 45%,transparent);color:var(--am-danger)}
.am-notice-row[data-severity="warning"]{border-color:color-mix(in srgb,var(--am-warn) 50%,transparent);color:var(--am-warn)}
.am-notice-body{flex:1;min-width:0}
.am-tool-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0}
.am-tool-toggle{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:0 2px;text-decoration:underline}
.am-tool-detail{width:100%;margin:2px 0 0 14px;padding:var(--am-space-2) var(--am-space-3);border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);font-family:var(--am-font-code);font-size:var(--am-text-code-block);white-space:pre-wrap;max-height:190px;overflow:auto}
/* execution log: the single collapsible area for raw tool calls and thinking */
.am-exec-log{border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);padding:var(--am-space-2) var(--am-space-3);font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log[data-failed="true"]{border-color:color-mix(in srgb,var(--am-danger) 40%,transparent)}
.am-exec-log-head{display:flex;align-items:center;gap:var(--am-space-2);width:100%;border:0;background:transparent;padding:0;color:inherit;font:inherit;font-size:var(--am-text-sm);cursor:pointer;text-align:left}
.am-exec-log-head:hover .am-exec-log-title{color:var(--dsw-alias-label-primary,#111827)}
.am-exec-log-caret{width:12px;flex:none}
.am-exec-log-title{font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-exec-log-meta{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log-alert{font-weight:600;color:var(--am-danger)}
.am-exec-log-running{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-exec-log-body{margin-top:var(--am-space-2);padding-top:var(--am-space-2);border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16));display:flex;flex-direction:column;gap:var(--am-space-2);max-height:360px;overflow:auto}
.am-exec-log-body .am-tool{padding:1px 0}
/* transcript turns: spacing carries the hierarchy, one prompt plus its records is one turn */
.am-turn{display:flex;flex-direction:column;gap:var(--am-space-3);min-width:0;animation:am-rise .22s ease-out both}
.am-msg-face{flex:none;display:inline-flex}
.am-typing-label{color:var(--dsw-alias-label-secondary,#4b5563);font-weight:500}
.am-typing-dots{display:inline-flex;align-items:center;gap:3px}
.am-typing-dots span{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.35;animation:am-bounce 1.25s ease-in-out infinite}
.am-typing-dots span:nth-child(2){animation-delay:.15s}
.am-typing-dots span:nth-child(3){animation-delay:.3s}
.am-turn-status{display:flex;align-items:center;gap:var(--am-space-2);min-height:20px;margin-left:calc(32px + var(--am-space-4));font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);animation:am-fade-in .18s ease-out}
.am-turn-status-phase{font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-turn-status-time{font-size:var(--am-text-xs);font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-turn-done{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-height:20px;margin-left:calc(32px + var(--am-space-4));font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);opacity:.82;transition:opacity .15s ease;animation:am-fade-in .22s ease-out}
.am-turn-done:hover{opacity:1}
.am-turn-done-mark{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex:none;border-radius:50%;background:var(--am-ok-tint);color:var(--am-ok);font-size:9px;font-weight:700}
.am-turn-done-title{font-weight:600;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-turn-done[data-state="failed"]{color:var(--am-danger);opacity:.95}
.am-turn-done[data-state="failed"] .am-turn-done-title{color:var(--am-danger)}
.am-turn-done[data-state="failed"] .am-turn-done-mark{background:var(--am-danger-tint);color:var(--am-danger)}
.am-turn-done-sep{opacity:.45}
.am-turn-done-time{font-variant-numeric:tabular-nums}
.am-stream-caret{display:inline-block;width:2px;height:1em;margin-left:2px;vertical-align:-2px;border-radius:1px;background:currentColor;animation:am-caret 1.05s steps(1,end) infinite}
@keyframes am-rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes am-fade-in{from{opacity:0}to{opacity:1}}
@keyframes am-spin{to{transform:rotate(360deg)}}
@keyframes am-bounce{0%,60%,100%{transform:translateY(0);opacity:.35}30%{transform:translateY(-3px);opacity:.9}}
@keyframes am-caret{0%,45%{opacity:.15}50%,100%{opacity:.8}}
.am-meter{display:inline-flex;align-items:center;gap:var(--am-space-2);font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-meter-bar{width:54px;height:4px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);overflow:hidden;flex:none}
.am-meter-fill{height:100%;background:var(--dsw-alias-label-secondary,#4b5563)}
.am-mesh-pane{height:100%;min-height:0;width:100%}
.am-error-inline{font-size:var(--am-text-sm);color:var(--am-danger)}
.am-toasts{display:flex;flex-direction:column;align-items:stretch;gap:var(--am-space-1);min-width:0;flex:1 1 auto;max-width:100%}
.am-toast{display:flex;align-items:center;gap:var(--am-space-2);min-width:0;padding:3px 4px 3px 8px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-toast[data-level="warning"]{color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 40%,transparent)}
.am-toast[data-level="info"]{color:var(--dsw-alias-label-secondary,#4b5563);border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-toast-source{flex:none;font-weight:600;white-space:nowrap}
.am-toast-msg{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.am-toast-count,.am-toast-time{flex:none;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);font-variant-numeric:tabular-nums}
.am-conn{display:inline-flex;align-self:center;max-width:100%}
.am-dim{font-weight:400;color:var(--dsw-alias-label-tertiary,#6b7280)}

/* swarm */
.am-swarm{display:flex;flex-direction:column;gap:16px;width:100%;min-width:0}
.am-swarm-start{display:flex;flex-direction:column;gap:12px;width:100%;min-width:0;padding:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-swarm-goal{height:auto;min-height:60px;padding:8px 9px;line-height:1.5;resize:vertical}
.am-chip-toggle{height:26px;padding:0 10px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-sm);font-weight:500;cursor:pointer;white-space:nowrap}
.am-chip-toggle[data-on=true]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#ffffff)}
.am-swarm-card{display:flex;flex-direction:column;gap:12px;width:100%;min-width:0;padding:14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:var(--am-radius-lg);background:var(--dsw-alias-bg-layer-1,transparent)}
.am-swarm-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--am-space-5);flex-wrap:wrap}
.am-swarm-members{display:flex;flex-direction:column;gap:8px}
.am-member{padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-member-head{display:flex;align-items:flex-start;gap:var(--am-space-4)}
.am-line{font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-line[data-kind=blocked]{color:var(--am-warn)}
.am-line[data-kind=waiting]{color:var(--dsw-alias-label-secondary,#4b5563)}
.am-workgraph-card{padding:12px 10px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.03))}
.am-topo-viewport{width:100%;overflow-x:auto;overflow-y:visible;padding:2px 0 4px}
.am-topo-canvas{position:relative;margin:0 auto;min-height:124px}
.am-topo{color:var(--dsw-alias-label-tertiary,#6b7280);display:block;overflow:visible}
.am-topo-layer{position:absolute;inset:0;pointer-events:none}
.am-topo-node{position:absolute;display:flex;flex-direction:column;gap:5px;padding:8px 9px 7px 12px;border-radius:var(--am-radius-md);border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.26));background:var(--dsw-alias-bg-base,#ffffff);box-shadow:0 2px 8px rgba(0,0,0,.05);transition:border-color .14s,box-shadow .14s,transform .14s,opacity .14s;overflow:hidden;text-align:left}
.am-topo-node[data-clickable="true"]{cursor:pointer}
.am-topo-node[data-clickable="true"]:hover{border-color:var(--dsw-alias-label-secondary,#4b5563);box-shadow:0 4px 14px rgba(0,0,0,.09);transform:translateY(-1px)}
.am-topo-node[data-selected="true"]{border-color:var(--dsw-alias-label-primary,#111827);box-shadow:0 0 0 1.5px var(--dsw-alias-label-primary,#111827),0 4px 14px rgba(0,0,0,.09)}
.am-topo-node[data-state=working]{border-color:color-mix(in srgb,var(--am-warn-dot) 55%,transparent)}
.am-topo-node[data-state=failed]{border-color:color-mix(in srgb,var(--am-danger-dot) 60%,transparent)}
.am-topo-node[data-state=killed]{opacity:.52}
.am-topo-node[data-state=proposed]{border:1.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.55));background:var(--am-fill-subtle);opacity:.92}
.am-topo-node[data-paused="true"]{border:1.5px dashed color-mix(in srgb,var(--am-warn) 55%,transparent);background:var(--am-warn-tint)}
.am-topo-node[data-gate="passed"]{border-color:color-mix(in srgb,var(--am-ok-dot) 55%,transparent)}
.am-topo-node[data-health="missing"],.am-topo-node[data-health="invalid"]{border:1.5px dashed var(--am-danger)}
.am-topo-spine{position:absolute;left:0;top:0;bottom:0;width:3.5px}
.am-topo-card-head{display:flex;align-items:center;gap:8px;min-width:0}
.am-topo-avatar-bg{display:inline-flex;flex:none}
.am-topo-node[data-state=proposed] .am-topo-avatar-bg{outline:1px dashed rgba(156,163,175,.8);border-radius:50%}
.am-topo-card-id{display:flex;flex-direction:column;min-width:0;flex:1}
.am-topo-mascot{image-rendering:pixelated}
.am-topo-name{color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-sm);font-weight:600;line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-topo-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-2xs);line-height:1.25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-topo-ver-pill{display:inline-flex;align-items:center;height:18px;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:600;cursor:pointer;flex:none;line-height:1}
.am-topo-ver-pill:hover{border-color:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-label-primary,#111827)}
.am-topo-status-pill{display:inline-flex;align-items:center;gap:4px;flex:none}
.am-topo-status-dot{width:6px;height:6px;border-radius:50%;flex:none}
.am-topo-status{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-topo-card-summary{display:flex;align-items:center;gap:5px;min-width:0;font-size:var(--am-text-xs);line-height:1.35;color:var(--dsw-alias-label-secondary,#4b5563)}
.am-topo-card-summary[data-kind="blocked"]{color:var(--am-danger)}
.am-topo-card-summary[data-kind="paused"]{color:var(--am-warn)}
.am-topo-card-summary-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.am-topo-card-scope{font-size:var(--am-text-2xs);line-height:1.3;color:var(--dsw-alias-label-tertiary,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-topo-actions{display:flex;align-items:center;flex-wrap:nowrap;gap:4px;margin-top:auto;padding-top:2px;min-width:0;overflow-x:auto;scrollbar-width:none}
.am-topo-actions::-webkit-scrollbar{display:none}
.am-topo-actions .am-btn.tiny{height:21px;padding:0 6px;font-size:var(--am-text-2xs);white-space:nowrap;flex:none}
.am-topo-actions .am-btn.tiny.danger{margin-left:auto}
.am-topo-edge{fill:none;stroke:rgba(128,128,128,.45);stroke-width:1.5;stroke-linecap:round}
.am-topo-edge.peer{stroke-dasharray:3 3;stroke:rgba(128,128,128,.35)}
.am-topo-edge.paused{stroke:var(--am-danger-dot);stroke-dasharray:4 3}
.am-topo-edge.latest{stroke:var(--am-accent,#2563eb);stroke-dasharray:none;opacity:1}
.am-topo-node.am-topo-fold{border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.48));background:var(--am-fill-subtle)}
.am-topo-fold-bar{display:flex;justify-content:center;padding:6px 0 2px}
.am-replay-banner{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:var(--am-radius-sm);border:0.5px solid color-mix(in srgb,var(--am-accent) 45%,transparent);background:var(--am-accent-tint);color:var(--am-accent);font-size:var(--am-text-xs);font-weight:500}
.am-topo-spawn{fill:none;stroke:rgba(128,128,128,.36);stroke-width:1.5;stroke-linecap:round;stroke-dasharray:4 3}
.am-topo-spawn.proposed{stroke:rgba(156,163,175,.65);stroke-dasharray:5 4}
.am-graph-drawer{display:flex;flex-direction:column;gap:8px;padding:10px 11px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-graph-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.am-diff-drawer{border-color:color-mix(in srgb,var(--am-ok-dot) 45%,transparent)}
.am-autonomy-toggle{display:inline-flex;align-items:center;gap:5px}
.am-autonomy-toggle[data-on="true"]{border-color:color-mix(in srgb,var(--am-warn) 48%,transparent);background:var(--am-warn-tint);color:var(--am-warn)}
.am-autonomy-dot{width:6px;height:6px;border-radius:50%;flex:none;background:var(--am-ok-dot)}
.am-autonomy-dot[data-mode="supervised"]{background:var(--am-warn-dot)}
.am-topo-overview{display:flex;flex-direction:column;gap:10px;padding:11px 12px;border-radius:var(--am-radius-lg);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-topo-section{display:flex;flex-direction:column;gap:4px;min-width:0}
.am-topo-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.am-topo-label{font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280);letter-spacing:.02em}
.am-topo-goal-text{font-size:var(--am-text-sm);color:var(--dsw-alias-label-primary,#111827);line-height:1.5;white-space:pre-wrap;word-break:break-word}
.am-topo-goal-text[data-clamped="true"]{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.am-goal{gap:6px;font-size:var(--am-text-xs);line-height:1.5;overflow-wrap:anywhere}
.am-goal-row{display:flex;align-items:center;flex-wrap:wrap;gap:5px;min-width:0}
.am-goal-row>.am-topo-label:first-child,.am-goal-meta{margin-right:auto}
.am-goal-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-goal-row .am-btn.tiny{height:22px;padding:0 6px;font-size:var(--am-text-xs)}
.am-goal-focus,.am-goal-result{border-left:2px solid var(--am-accent);padding-left:8px;color:var(--dsw-alias-label-secondary,#4b5563);white-space:pre-wrap}
.am-goal-result{border-color:var(--dsw-alias-label-tertiary,#6b7280);max-height:9em;overflow:auto}
.am-goal-focus strong,.am-goal-result strong{margin-right:6px;color:var(--dsw-alias-label-primary,#111827);font-weight:600}
.am-goal-versions{max-height:240px;overflow:auto;overscroll-behavior:contain}
.am-goal-version,.am-goal-editor{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle)}
.am-goal-version+.am-goal-version{margin-top:6px}
.am-goal-copy{white-space:pre-wrap}
.am-goal-warning{color:var(--am-warn)}
.am-goal-editor textarea.am-input{height:auto;resize:vertical;min-height:64px;padding:6px 9px;line-height:1.5;font:inherit}
.am-topo-charter-text{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);line-height:1.45;white-space:pre-wrap;word-break:break-word;padding:6px 8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chips{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.am-topo-chip{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:var(--am-radius-pill);font-size:var(--am-text-xs);font-weight:500;background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-chip[data-tone="warn"]{background:var(--am-warn-tint);color:var(--am-warn);border-color:color-mix(in srgb,var(--am-warn) 32%,transparent)}
.am-topo-chip[data-tone="danger"]{background:var(--am-danger-tint);color:var(--am-danger);border-color:color-mix(in srgb,var(--am-danger) 30%,transparent)}
.am-topo-chip[data-tone="ok"]{background:var(--am-ok-tint);color:var(--am-ok);border-color:color-mix(in srgb,var(--am-ok-dot) 28%,transparent)}
.am-topo-roster{display:flex;flex-direction:column;gap:5px;padding-top:8px;border-top:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item{display:flex;align-items:flex-start;gap:8px;width:100%;padding:6px 8px;border-radius:var(--am-radius-sm);border:0.5px solid transparent;background:transparent;text-align:left;cursor:pointer;transition:background .12s,border-color .12s}
.am-topo-roster-item:hover{background:var(--am-fill-subtle);border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-topo-roster-item[data-selected="true"]{background:var(--am-fill-strong);border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28))}
.am-topo-roster-item[data-proposed="true"]{border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.5));opacity:.85}
.am-proposal-panel{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.42));border-radius:var(--am-radius-md);background:var(--am-fill-subtle)}
.am-proposal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-proposal-card{display:flex;flex-direction:column;gap:5px;padding:7px 9px;border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.45));border-radius:var(--am-radius-sm);background:transparent}
.am-proposal-card[data-editing="true"]{border-color:var(--dsw-alias-label-primary,#111827);background:var(--am-fill-subtle)}
.am-proposal-card-head{display:flex;flex-direction:column;gap:5px;cursor:pointer;border-radius:var(--am-radius-xs)}
.am-proposal-card-head:hover{background:var(--am-fill-subtle)}
.am-proposal-editor{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.38))}
.am-recovered-card{display:flex;flex-direction:column;gap:5px;padding:8px 9px;border:0.5px dashed var(--am-warn);border-radius:var(--am-radius-sm);background:transparent}
.am-topo-roster-item[data-health="missing"],.am-topo-roster-item[data-health="invalid"]{border:0.5px dashed var(--am-danger)}
.am-proposal-brief{font-size:var(--am-text-sm);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;white-space:pre-wrap}
.am-tree-row[data-proposed="true"]{border:0.5px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.48));background:var(--am-fill-subtle);opacity:.88}
.am-topo-roster-dot{width:7px;height:7px;border-radius:50%;margin-top:5px;flex:none}
.am-topo-roster-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.am-topo-roster-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:var(--am-text-xs)}
.am-topo-roster-name{font-weight:600;color:var(--dsw-alias-label-primary,#111827)}
.am-topo-roster-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-topo-roster-scope{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-swarm-board{display:flex;flex-direction:column;gap:8px}
.am-post{padding:10px 12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 1px 3px rgba(0,0,0,.03);font-size:var(--am-text-sm);display:flex;flex-direction:column;gap:7px}
.am-post[data-kind="result"]{border-left:2.5px solid var(--am-ok-dot)}
.am-post[data-kind="question"]{border-left:2.5px solid var(--am-warn-dot)}
.am-post[data-kind="blocker"]{border-left:2.5px solid var(--am-danger-dot)}
.am-post[data-kind="brief"],.am-post[data-kind="directive"]{border-left:2.5px solid var(--am-accent)}
.am-post[data-urgent=true]{border-color:color-mix(in srgb,var(--am-danger) 50%,transparent);background:var(--am-danger-tint)}
.am-post[data-undelivered=true]{border-color:color-mix(in srgb,var(--am-danger) 42%,transparent)}
.am-post-delivery{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.am-delivery-pill{display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:var(--am-radius-pill);font-size:var(--am-text-2xs);font-weight:500}
.am-delivery-pill[data-tone="err"]{background:var(--am-danger-tint);color:var(--am-danger);border:0.5px solid color-mix(in srgb,var(--am-danger) 35%,transparent)}
.am-delivery-pill[data-tone="warn"]{background:var(--am-warn-tint);color:var(--am-warn);border:0.5px solid color-mix(in srgb,var(--am-warn) 35%,transparent)}
.am-timeline-bar{display:flex;align-items:center;gap:8px;padding:4px 8px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));flex:none}
.am-timeline-label{font-size:var(--am-text-xs);font-weight:500;color:var(--dsw-alias-label-secondary,#4b5563);white-space:nowrap}
.am-timeline-range{flex:1;min-width:80px;accent-color:var(--am-accent,#2563eb);cursor:pointer}
.am-post-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary,#6b7280);font-size:var(--am-text-xs)}
.am-post-seq{font-family:var(--am-font-code);font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#9ca3af)}
.am-post-meta-right{margin-left:auto;display:inline-flex;align-items:center;gap:5px;flex:none}
.am-board-pill{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px 0 5px;border-radius:var(--am-radius-pill);border:1px solid rgba(128,128,128,.24);background:rgba(128,128,128,.08);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;line-height:1;white-space:nowrap;transition:background .12s,border-color .12s}
button.am-board-pill{cursor:pointer}
button.am-board-pill:hover{filter:brightness(.96)}
.am-board-pill[data-adapter="dsh"]{border-color:color-mix(in srgb,var(--am-accent) 30%,transparent);background:var(--am-accent-tint)}
.am-board-pill[data-adapter="qoder"]{border-color:rgba(42,219,92,.36);background:rgba(42,219,92,.11)}
.am-board-pill[data-adapter="antigravity"]{border-color:rgba(49,134,255,.32);background:rgba(49,134,255,.10)}
.am-board-pill[data-adapter="claude"]{border-color:rgba(201,106,75,.34);background:rgba(201,106,75,.10)}
.am-board-pill[data-adapter="codex"]{border-color:rgba(132,102,246,.34);background:rgba(132,102,246,.10)}
.am-board-pill[data-role="host"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--am-fill-subtle);padding:0 8px}
.am-board-pill[data-role="all"]{border-color:rgba(99,102,241,.3);background:rgba(99,102,241,.09);padding:0 8px}
.am-post-kind{display:inline-flex;align-items:center;height:19px;padding:0 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-post-kind[data-kind="result"]{background:var(--am-ok-tint);color:var(--am-ok)}
.am-post-kind[data-kind="question"]{background:var(--am-warn-tint);color:var(--am-warn)}
.am-post-kind[data-kind="blocker"]{background:var(--am-danger-tint);color:var(--am-danger)}
.am-post-kind[data-kind="brief"],.am-post-kind[data-kind="directive"]{background:var(--am-accent-tint);color:var(--am-accent)}
.am-arrow{opacity:.55;font-size:var(--am-text-xs)}
.am-post-body{white-space:pre-wrap;word-break:break-word;line-height:1.55;color:var(--dsw-alias-label-primary,#111827)}
.am-restores{padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid color-mix(in srgb,var(--am-warn) 50%,transparent);background:var(--am-warn-tint);font-size:var(--am-text-sm);color:var(--am-warn);display:flex;flex-direction:column;gap:2px}

/* swarm composer bar, @Agent slot capsules & popover */
.am-swarm-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--am-space-3);padding:7px 11px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));font-size:var(--am-text-sm);flex:none}
.am-swarm-strip-main{display:flex;align-items:center;gap:var(--am-space-2);min-width:0;flex-wrap:wrap}
.am-swarm-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:6px 14px 5px;border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.am-swarm-bar-right{margin-left:auto}
.am-slot-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--am-space-2)}
.am-slot-chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 6px 0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-xs);font-weight:500;max-width:100%}
.am-slot-chip[data-open="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-slot-btn{display:inline-flex;align-items:center;gap:5px;border:0;background:transparent;padding:0;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.am-slot-meta{color:var(--dsw-alias-label-tertiary,#6b7280);font-weight:400;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-slot-pop{position:absolute;left:12px;right:12px;bottom:calc(100% + 6px);z-index:45;padding:12px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32));background:var(--dsw-alias-bg-base,#fff);box-shadow:0 14px 36px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:10px}
.am-slot-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--am-text-sm);font-weight:600}
.am-slot-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%}
.am-effort-pills{display:flex;flex-wrap:wrap;gap:4px}
.am-pop-section{padding:4px 8px 2px;font-size:var(--am-text-xs);font-weight:600;color:var(--dsw-alias-label-tertiary,#6b7280)}

/* right-side swarm dock */
.am-dock{display:flex;flex-direction:column;height:100%;min-height:0;width:100%;padding:10px 12px 12px;gap:10px;box-sizing:border-box}
.am-dock *{box-sizing:border-box}
.am-dock-modebar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none}
.am-seg{display:inline-flex;padding:2px;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle);gap:2px}
.am-seg-btn{height:24px;padding:0 10px;border:0;border-radius:var(--am-radius-xs);background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.am-seg-btn[data-active="true"]{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111827);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.am-dock-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex:none}
.am-dock-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px}
.am-dock-tabs{display:flex;gap:14px;border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));flex:none}
.am-dock-tabs .am-tab{padding:5px 1px 7px;font-size:var(--am-text-sm)}
.am-eff-toggle{margin-left:auto;align-self:center;border:0;border-radius:var(--am-radius-xs);padding:4px 6px;background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-sm);cursor:pointer;white-space:nowrap}
.am-eff-toggle::after{content:'';display:inline-block;vertical-align:3px;width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:0 2px 0 7px}
.am-eff-toggle:hover{background:var(--am-fill-subtle)}
.am-eff-toggle[aria-expanded=true]{background:var(--am-accent-tint);color:var(--am-accent)}
.am-eff-toggle[aria-expanded=true]::after{transform:rotate(225deg);vertical-align:0}
.am-eff{flex:0 1 auto;min-height:0;max-height:min(46vh,480px);overflow:auto;overscroll-behavior:contain;padding:0 10px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:var(--am-radius-md);font-size:var(--am-text-sm);line-height:1.55;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.am-eff-line,.am-eff-title{display:flex;align-items:center;justify-content:space-between;gap:6px}
.am-eff-line{padding:8px 0 4px}
.am-eff-title{margin-top:12px;padding:8px 0 4px;border-top:1px solid var(--am-fill-subtle);font-size:var(--am-text-md);font-weight:600}
.am-eff-note,.am-eff dt,.am-eff-line span,.am-eff-title span,.am-eff thead th,.am-eff small{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);font-weight:400}
.am-eff-warning{color:var(--am-warn)}
.am-eff-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:8px;margin:6px 0;border-radius:var(--am-radius-sm);background:var(--am-fill-subtle)}
.am-eff dd{margin:0;font-size:var(--am-text-xl);font-weight:600}
.am-eff table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:inherit;color:inherit}
.am-eff th,.am-eff td{font-weight:400;text-align:right;padding:5px 2px;vertical-align:top}
.am-eff th:first-child{text-align:left;width:30%}
.am-eff th:nth-child(2){width:13%}
.am-eff tbody tr{border-top:1px solid var(--am-fill-subtle)}
.am-eff small{display:block}
.am-eff-track{height:4px;margin:4px 0 7px;border-radius:4px;background:var(--am-fill-subtle);overflow:hidden}
.am-eff-track>div{height:100%;background:var(--am-accent);border-radius:inherit}
.am-eff td .am-eff-track{height:3px;margin-bottom:0}
.am-eff td .am-eff-track>div{margin-left:auto}
.am-tree-row{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,transparent)}
.am-tree-row[data-depth="1"]{margin-left:14px;border-left:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35))}
.am-tree-row[data-depth="2"]{margin-left:28px;border-left:2px solid rgba(59,130,246,.45)}
.am-tree-row[data-selected="true"]{border-color:var(--dsw-alias-label-primary,#111827)}
.am-tree-row[data-clickable="true"]{cursor:pointer;transition:background .12s,border-color .12s}
.am-tree-row[data-clickable="true"]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.06));border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.36))}
.am-tree-row-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.am-tree-row-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
.am-member-strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;flex:none}
.am-member-pill{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;white-space:nowrap;flex:none}
.am-member-pill[data-active="true"]{background:var(--dsw-alias-label-primary,#111827);border-color:transparent;color:var(--dsw-alias-bg-base,#fff)}
.am-board-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:none}
.am-tag{display:inline-flex;align-items:center;padding:1px 6px;border-radius:var(--am-radius-xs);background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-code-wrap{position:relative;margin:0 0 8px}
.am-code-wrap pre{margin:0}
.am-code-copy{position:absolute;top:6px;right:6px;height:22px;padding:0 7px;border-radius:var(--am-radius-xs);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);cursor:pointer;opacity:.75;transition:opacity .12s}
.am-code-copy:hover{opacity:1;color:var(--dsw-alias-label-primary,#111827)}
/* #5 direct-manipulation work graph: green gate badge, in-place node cards, full-canvas reuse */
.am-gate-badge{display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-ok-dot) 55%,transparent);background:var(--am-ok-tint);color:var(--am-ok);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap}
.am-tree-row[data-paused="true"]{border-style:dashed;border-color:color-mix(in srgb,var(--am-warn) 45%,transparent);background:var(--am-warn-tint)}
.am-line[data-kind="paused"]{color:var(--am-warn)}
.am-node-cards{display:flex;flex-direction:column;gap:6px}
/* #6 unified attention inbox: top-of-workbench triage bar + collapsible drawer */
.am-inbox{display:flex;flex-direction:column;gap:6px;flex:none;border:0.5px solid color-mix(in srgb,var(--am-warn) 42%,transparent);border-radius:var(--am-radius-md);background:var(--am-warn-tint);padding:6px 8px}
.am-inbox[data-empty="true"]{background:transparent;border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.2));padding:3px 8px;opacity:.75}
.am-inbox[data-empty="true"]:hover{opacity:1}
.am-inbox[data-empty="true"][data-open="false"] .am-inbox-chip[data-empty="true"]{display:none}
.am-inbox-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-inbox-toggle{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;border:0;background:transparent;padding:2px 0;color:var(--dsw-alias-label-primary,#111827);cursor:pointer;font:inherit;text-align:left}
.am-inbox-badge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:var(--am-radius-pill);background:var(--dsw-alias-label-primary,#111827);color:var(--dsw-alias-bg-base,#fff);font-size:var(--am-text-xs);font-weight:700}
.am-inbox-badge[data-empty="true"]{background:var(--am-fill-subtle);color:var(--dsw-alias-label-tertiary,#6b7280);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.32))}
.am-inbox-title{font-size:var(--am-text-sm);font-weight:600}
.am-inbox-chip{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-2xs);font-weight:500;white-space:nowrap}
.am-inbox-chip[data-kind="permission"]{color:#b91c1c;border-color:rgba(185,28,28,.35)}
.am-inbox-chip[data-kind="blocker"]{color:#b45309;border-color:rgba(180,83,9,.35)}
.am-inbox-chip[data-kind="deliverable"]{color:#15803d;border-color:rgba(21,128,61,.3)}
.am-inbox-chip[data-empty="true"]{opacity:.55}
.am-inbox-hint{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-inbox-drawer{display:none;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto;padding:2px 1px 0}
.am-inbox[data-open="true"] .am-inbox-drawer{display:flex}
.am-inbox-empty{padding:8px 4px;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-inbox-item{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-base,#fff)}
.am-inbox-item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.am-inbox-subject{font-size:var(--am-text-sm);font-weight:600}
.am-inbox-vendor{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-inbox-kind{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--am-radius-xs);font-size:var(--am-text-2xs);font-weight:600;background:var(--am-fill-subtle);color:var(--dsw-alias-label-secondary,#4b5563);white-space:nowrap}
.am-inbox-kind[data-tone="err"]{color:#b91c1c;background:rgba(185,28,28,.1)}
.am-inbox-kind[data-tone="warn"]{color:#b45309;background:rgba(180,83,9,.12)}
.am-inbox-kind[data-tone="ok"]{color:#15803d;background:rgba(21,128,61,.1)}
.am-inbox-requester,.am-inbox-time{font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap}
.am-inbox-time{margin-left:auto}
.am-inbox-item-title{font-size:var(--am-text-sm);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-inbox-item-summary{font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.am-inbox-actions{display:flex;flex-wrap:wrap;gap:4px}
.am-inbox-host-dot{width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-border-l2,rgba(128,128,128,.4));flex:none}
.am-workbench-full{height:auto;min-height:560px;max-height:calc(100vh - 180px)}
.am-workbench-full .am-dock-body{max-height:calc(100vh - 280px)}
.am-workbench-full-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(320px,1fr);gap:14px;flex:1;min-height:0;align-items:stretch}
.am-workbench-graph-col{display:flex;flex-direction:column;min-width:0;min-height:0}
.am-workbench-side-col{display:flex;flex-direction:column;gap:10px;min-width:0;min-height:0;padding-left:14px;border-left:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24))}
@media (max-width:920px){.am-workbench-full-grid{grid-template-columns:minmax(0,1fr)}.am-workbench-side-col{padding-left:0;padding-top:10px;border-left:0;border-top:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24))}}
.am-scroll-wrap{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.am-scroll-bottom{position:absolute;left:50%;bottom:10px;z-index:10;transform:translateX(-50%);display:inline-flex;align-items:center;height:28px;padding:0 12px;border-radius:var(--am-radius-pill);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4b5563);font-size:var(--am-text-xs);font-weight:500;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.08);transition:transform .15s ease,background .15s ease}
.am-scroll-bottom:hover{transform:translateX(-50%) translateY(-1px);background:var(--am-fill-subtle)}
.am-typing{display:inline-flex;align-items:center;gap:7px;min-height:20px;font-size:var(--am-text-sm);color:var(--dsw-alias-label-tertiary,#6b7280);padding:0}
.am-typing-pulse{display:inline-block;width:9px;height:9px;flex:none;border-radius:var(--am-radius-pill);border:1.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.38));border-top-color:var(--dsw-alias-label-secondary,#4b5563);animation:am-spin .9s linear infinite}
.am-turn-status[data-waiting-approval="true"]{color:var(--am-warn);font-weight:600}
.am-turn-status-wait-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--am-warn);flex:none}
@media (prefers-reduced-motion:reduce){.am-turn,.am-turn-done,.am-turn-status{animation:none}.am-typing-pulse{animation-duration:2.6s}.am-send-spinner{animation-duration:2400ms}.am-stream-caret{animation:none;opacity:.65}.am-scroll-bottom{transition:none}}
@media (max-width:720px){.am-mesh{gap:var(--am-space-2)}.am-mesh-body{gap:18px;padding:4px 2px 8px}.am-msg.user{max-width:88%}.am-msg.assistant{column-gap:var(--am-space-3)}.am-turn{gap:var(--am-space-2)}}
@media (max-width:640px){.am-skill-row{flex-wrap:wrap;gap:4px 8px}.am-skill-name{flex:1 1 100%}.am-skill-desc{flex:1 1 100%}.am-skill-search-wrap{flex:1 1 100%}}
@media (max-width:560px){.am-bar{flex-wrap:wrap;row-gap:6px;padding:0 var(--am-space-3) var(--am-space-2);min-height:36px}.am-bar > .am-ctrl-group{flex:1 1 auto}.am-bar > .am-ctrl-group:last-child{flex:none;margin-left:auto}.am-bar .am-tool-btn,.am-bar .am-switch{padding:0 6px}.am-code-copy{display:none}}
@media (max-width:480px){.am-msg.user{max-width:92%;padding:8px 12px;border-radius:14px 14px 5px 14px}.am-msg.assistant{grid-template-columns:minmax(0,1fr)}.am-msg.assistant .am-msg-face{display:none}.am-turn-status,.am-turn-done{margin-left:0}.am-turn-done{font-size:var(--am-text-2xs);gap:4px}}
@container am-composer (max-width:760px){.am-bar :is(.am-switch-label,.am-ws-label,.am-swarm-toggle-label,.am-switch .am-switch-caret,[data-role="ws-toggle"] .am-switch-caret){display:none}.am-bar :is(.am-switch,.am-swarm-toggle,[data-role="ws-toggle"]){width:28px;padding:0;justify-content:center}}
@container am-composer (max-width:560px){.am-bar{gap:6px;padding:0 var(--am-space-4) var(--am-space-3)}.am-bar .am-switch,.am-bar .am-tool-btn{padding:0 6px;gap:4px}.am-swarm-bar{padding:5px 12px 4px;gap:4px}}
@container am-composer (max-width:460px){.am-cfg-trigger-effort{display:none}}
@container am-composer (max-width:360px){.am-perm-label,.am-swarm-bar-count,.am-tool-btn[data-permission] .am-switch-caret{display:none}}
/* subscription quota cards and details */
.am-quota-card{display:flex;flex-direction:column;gap:6px;padding:7px 9px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));font-size:var(--am-text-xs)}
.am-quota-card[data-state="limited"]{border-color:color-mix(in srgb,var(--am-danger) 42%,transparent);background:var(--am-danger-tint)}
.am-quota-card[data-state="unauthenticated"]{border-color:color-mix(in srgb,var(--am-warn) 42%,transparent);background:var(--am-warn-tint)}
.am-quota-head{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.am-quota-head-left{display:flex;align-items:center;gap:5px;min-width:0;flex:1 1 auto;flex-wrap:wrap}
.am-quota-plan{display:inline-flex;align-items:center;padding:1px 7px;border-radius:var(--am-radius-pill);border:0.5px solid color-mix(in srgb,var(--am-accent) 32%,transparent);background:var(--am-accent-tint);color:var(--dsw-alias-label-primary,#111827);font-size:var(--am-text-2xs);font-weight:600;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.am-quota-time{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280);white-space:nowrap;flex:none}
.am-quota-bars{display:flex;flex-direction:column;gap:5px}
.am-quota-row{display:grid;grid-template-columns:minmax(0,1fr) 54px auto;align-items:center;gap:6px}
.am-quota-row-label{color:var(--dsw-alias-label-secondary,#4b5563);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.am-quota-bar{height:5px;border-radius:var(--am-radius-pill);background:var(--am-fill-subtle);overflow:hidden}
.am-quota-bar.wide{width:100%;height:6px}
.am-quota-bar-fill{display:block;height:100%;border-radius:var(--am-radius-pill);background:var(--am-ok-dot);transition:width .18s ease}
.am-quota-bar-fill[data-tone="warn"]{background:var(--am-warn-dot)}
.am-quota-bar-fill[data-tone="err"]{background:var(--am-danger-dot)}
.am-quota-pct{font-variant-numeric:tabular-nums;font-weight:600;color:var(--am-ok);white-space:nowrap}
.am-quota-pct[data-tone="warn"]{color:var(--am-warn)}
.am-quota-pct[data-tone="err"]{color:var(--am-danger)}
.am-quota-note{font-size:var(--am-text-xs);line-height:1.45;color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-quota-note[data-tone="warn"]{color:var(--am-warn)}
.am-quota-note[data-tone="err"]{color:var(--am-danger)}
.am-quota-credits{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-quota-detail{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:var(--am-radius-md);border:0.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04))}
.am-quota-detail-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.am-quota-detail-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.am-quota-detail-meta{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:var(--am-text-xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
.am-quota-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.am-quota-group{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:var(--am-radius-sm);border:0.5px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-base,#fff)}
.am-quota-group-head{display:flex;flex-direction:column;gap:2px;font-size:var(--am-text-sm)}
.am-quota-group-desc{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280);line-height:1.4}
.am-quota-group-rows{display:flex;flex-direction:column;gap:8px}
.am-quota-detail-row{display:flex;flex-direction:column;gap:4px}
.am-quota-detail-row-top{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--am-text-xs);color:var(--dsw-alias-label-secondary,#4b5563)}
.am-quota-reset{font-size:var(--am-text-2xs);color:var(--dsw-alias-label-tertiary,#6b7280)}
`;
    return CSS;
  }
  __name(cssTemplate, "cssTemplate");

  // packages/dsh-plugin-agent-mesh/ui/src/components/editor.ts
  function matchMentionTrigger(beforeText) {
    const source = String(beforeText || "");
    const match = /(?:^|[^A-Za-z0-9._%+-])@([^\s@]*)$/.exec(source);
    if (!match) return null;
    const query = match[1];
    return {
      query,
      atOffset: source.length - query.length - 1
    };
  }
  __name(matchMentionTrigger, "matchMentionTrigger");
  function matchDollarTrigger(beforeText) {
    const source = String(beforeText || "");
    const match = /(?:^|[^A-Za-z0-9._%+-])\$([\w:.-]*)$/.exec(source);
    if (!match) return null;
    const query = match[1];
    return {
      query,
      atOffset: source.length - query.length - 1
    };
  }
  __name(matchDollarTrigger, "matchDollarTrigger");
  function resolveSwarmSlots(slots) {
    const list = Array.isArray(slots) ? slots : [];
    const countByAdapter = /* @__PURE__ */ new Map();
    const usedNames = /* @__PURE__ */ new Set();
    for (const slot of list) {
      if (!slot?.adapterId) continue;
      countByAdapter.set(slot.adapterId, (countByAdapter.get(slot.adapterId) || 0) + 1);
      if (slot.name && slot.name.trim()) {
        usedNames.add(slot.name.trim().toLowerCase());
      }
    }
    const seqByAdapter = /* @__PURE__ */ new Map();
    const labelById = /* @__PURE__ */ new Map();
    const tokenById = /* @__PURE__ */ new Map();
    const slotsPayload = [];
    for (const slot of list) {
      if (!slot?.adapterId) continue;
      const baseTitle = displayAdapterName(slot.adapterId);
      const total = countByAdapter.get(slot.adapterId) || 1;
      const idx = (seqByAdapter.get(slot.adapterId) || 0) + 1;
      seqByAdapter.set(slot.adapterId, idx);
      let effectiveName = (slot.name || "").trim();
      let displayLabel = effectiveName || (total > 1 ? `${baseTitle} #${idx}` : baseTitle);
      if (!effectiveName && total > 1) {
        let n = idx;
        while (usedNames.has(`${slot.adapterId}-${n}`.toLowerCase())) n += 1;
        effectiveName = `${slot.adapterId}-${n}`;
        usedNames.add(effectiveName.toLowerCase());
      }
      const promptToken = effectiveName ? `@${effectiveName}` : `@${baseTitle}`;
      labelById.set(slot.id, displayLabel);
      tokenById.set(slot.id, promptToken);
      slotsPayload.push({
        adapterId: slot.adapterId,
        ...effectiveName ? { name: effectiveName } : {},
        ...slot.model ? { model: slot.model } : {},
        ...slot.reasoningEffort ? { reasoningEffort: slot.reasoningEffort } : {},
        ...slot.permission ? { permission: slot.permission } : {},
        ...slot.workspaceMode ? { workspaceMode: slot.workspaceMode } : {}
      });
    }
    return { slotsPayload, labelById, tokenById };
  }
  __name(resolveSwarmSlots, "resolveSwarmSlots");
  function buildSlotMetaSummary(slot, adapters) {
    if (!slot) return "";
    const adapter = (adapters || []).find((a) => a.id === slot.adapterId);
    const caps = extractCaps(adapter, null);
    const parts = [];
    if (slot.model) {
      const hit = caps.models?.options?.find((m) => m.id === slot.model);
      parts.push(hit?.label || slot.model);
    }
    if (slot.reasoningEffort) {
      parts.push(localizeOption(EFFORT_LABELS, slot.reasoningEffort, slot.reasoningEffort));
    }
    if (slot.permission === "read_only") parts.push(tr("common.modeReadOnly"));
    return parts.join(" · ");
  }
  __name(buildSlotMetaSummary, "buildSlotMetaSummary");
  function createLogoDomElement(adapterId, size = 20) {
    if (typeof document === "undefined") return null;
    const mark = pixelMascotUrl(adapterId);
    if (!mark) {
      const span = document.createElement("span");
      span.className = "am-logo-fallback";
      span.style.width = `${size}px`;
      span.style.height = `${size}px`;
      span.style.fontSize = `${Math.max(9, Math.round(size * 0.6))}px`;
      span.textContent = String(adapterId || "?").slice(0, 1).toUpperCase();
      return span;
    }
    const img = document.createElement("img");
    img.className = "am-mascot";
    img.dataset.portrait = adapterId;
    img.src = mark;
    img.width = img.height = size;
    img.alt = "";
    img.draggable = false;
    return img;
  }
  __name(createLogoDomElement, "createLogoDomElement");
  function createMentionPillElement(opts) {
    if (typeof document === "undefined") return null;
    const span = document.createElement("span");
    span.className = "am-mention-pill";
    span.setAttribute("contenteditable", "false");
    span.setAttribute("data-kind", opts.kind || "adapter");
    span.setAttribute("data-adapter", opts.adapterId || "dsh");
    if (opts.slotId) span.setAttribute("data-slot-id", opts.slotId);
    if (opts.memberName) span.setAttribute("data-member-name", opts.memberName);
    span.setAttribute("data-open", String(Boolean(opts.open)));
    span.title = opts.title || (opts.kind === "member" ? tr("chat.chipMemberTitle", { member: opts.memberName || opts.label }) : tr("chat.chipAgentTitle", { label: opts.label }));
    const logo = createLogoDomElement(opts.adapterId || "dsh");
    if (logo) span.appendChild(logo);
    const labelEl = document.createElement("span");
    labelEl.className = "am-mention-label";
    labelEl.textContent = opts.label || "";
    span.appendChild(labelEl);
    const metaEl = document.createElement("span");
    metaEl.className = "am-mention-meta";
    if (opts.meta) {
      metaEl.textContent = `· ${opts.meta}`;
    } else {
      metaEl.style.display = "none";
    }
    span.appendChild(metaEl);
    if (opts.kind !== "member") {
      const caretEl = document.createElement("span");
      caretEl.className = "am-mention-caret";
      caretEl.textContent = "▾";
      span.appendChild(caretEl);
    }
    return span;
  }
  __name(createMentionPillElement, "createMentionPillElement");
  function updateMentionPillElement(el, opts) {
    if (!el) return;
    el.setAttribute("data-open", String(Boolean(opts.open)));
    if (opts.title) el.title = opts.title;
    const labelEl = el.querySelector(".am-mention-label");
    if (labelEl && typeof opts.label === "string") {
      labelEl.textContent = opts.label;
    }
    const metaEl = el.querySelector(".am-mention-meta");
    if (metaEl) {
      if (opts.meta) {
        metaEl.textContent = `· ${opts.meta}`;
        metaEl.style.display = "";
      } else {
        metaEl.textContent = "";
        metaEl.style.display = "none";
      }
    }
  }
  __name(updateMentionPillElement, "updateMentionPillElement");
  function serializeEditorNode(root, slots, adapters) {
    if (!root) return { text: "", segments: [], activeSlotIds: /* @__PURE__ */ new Set() };
    const { labelById, tokenById } = resolveSwarmSlots(slots);
    const slotById = new Map((slots || []).map((slot) => [slot.id, slot]));
    const activeSlotIds = /* @__PURE__ */ new Set();
    const segments = [];
    const textParts = [];
    const pushText = /* @__PURE__ */ __name((str) => {
      if (!str) return;
      textParts.push(str);
      const prev = segments[segments.length - 1];
      if (prev && prev.type === "text") prev.text += str;
      else segments.push({ type: "text", text: str });
    }, "pushText");
    const walk = /* @__PURE__ */ __name((node) => {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
          pushText(child.nodeValue || "");
          continue;
        }
        if (child.nodeType !== 1) continue;
        const el = child;
        if (el.classList && el.classList.contains("am-mention-pill")) {
          const kind = el.getAttribute("data-kind") || "adapter";
          const adapterId = el.getAttribute("data-adapter") || "dsh";
          if (kind === "member") {
            const memberName = el.getAttribute("data-member-name") || "";
            const label = `@${memberName}`;
            textParts.push(label);
            segments.push({ type: "member", memberName, adapterId, label });
          } else {
            const slotId = el.getAttribute("data-slot-id") || "";
            if (slotId) activeSlotIds.add(slotId);
            const slot = slotById.get(slotId);
            const label = slotId && labelById.get(slotId) || el.querySelector?.(".am-mention-label")?.textContent || displayAdapterName(adapterId);
            const token = slotId && tokenById.get(slotId) || `@${displayAdapterName(adapterId)}`;
            const meta = slot ? buildSlotMetaSummary(slot, adapters) : "";
            textParts.push(token);
            segments.push({ type: "agent", slotId, adapterId, label, meta });
          }
          continue;
        }
        const tag = el.tagName;
        if (tag === "BR") {
          pushText("\n");
          continue;
        }
        const isBlock = tag === "DIV" || tag === "P";
        if (isBlock && textParts.length > 0 && !textParts[textParts.length - 1].endsWith("\n")) {
          pushText("\n");
        }
        walk(child);
      }
    }, "walk");
    walk(root);
    const rawText = textParts.join("").replace(/\u00a0/g, " ");
    return { text: rawText, segments, activeSlotIds };
  }
  __name(serializeEditorNode, "serializeEditorNode");
  function getCaretTriggerInfo(root) {
    if (typeof window === "undefined" || !root) return null;
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.startContainer)) return null;
    let textNode = null;
    let offset = 0;
    if (range.startContainer.nodeType === 3) {
      textNode = range.startContainer;
      offset = range.startOffset;
    } else if (range.startContainer.nodeType === 1 && range.startOffset > 0) {
      const prev = range.startContainer.childNodes[range.startOffset - 1];
      if (prev && prev.nodeType === 3) {
        textNode = prev;
        offset = (prev.nodeValue || "").length;
      }
    }
    if (!textNode) return null;
    const beforeInNode = (textNode.nodeValue || "").slice(0, offset).replace(/\u00a0/g, " ");
    const mention = matchMentionTrigger(beforeInNode);
    if (mention) {
      return {
        kind: "mention",
        query: mention.query,
        node: textNode,
        startOffset: mention.atOffset,
        endOffset: offset
      };
    }
    const dollar = matchDollarTrigger(beforeInNode);
    if (dollar) {
      return {
        kind: "command",
        sigil: "$",
        query: dollar.query.toLowerCase(),
        node: textNode,
        startOffset: dollar.atOffset,
        endOffset: offset
      };
    }
    const hasPills = Boolean(root.querySelector?.(".am-mention-pill"));
    if (!hasPills) {
      const fullBefore = (root.textContent || "").slice(0, offset).replace(/\u00a0/g, " ");
      if (fullBefore === beforeInNode) {
        const command = /^\/([\w:.-]*)$/.exec(beforeInNode);
        if (command) {
          return {
            kind: "command",
            sigil: "/",
            query: command[1].toLowerCase(),
            node: textNode,
            startOffset: 0,
            endOffset: offset
          };
        }
      }
    }
    return null;
  }
  __name(getCaretTriggerInfo, "getCaretTriggerInfo");
  function parseMentionedMembers(text, members) {
    const source = String(text || "");
    if (!source) return [];
    const found = [];
    if (/(?:^|[^A-Za-z0-9._%+-])@(?:all|全体)(?=$|[^A-Za-z0-9_-])/i.test(source)) {
      found.push("all");
    }
    const sorted = [...members || []].sort((a, b) => b.name.length - a.name.length);
    for (const member of sorted) {
      const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?:^|[^A-Za-z0-9._%+-])@${escaped}(?=$|[^A-Za-z0-9_-])`, "i");
      if (re.test(source) && !found.includes(member.name)) {
        found.push(member.name);
      }
    }
    return found;
  }
  __name(parseMentionedMembers, "parseMentionedMembers");
  function sortMembersTree(members) {
    const list = Array.isArray(members) ? members : [];
    const byName = new Map(list.map((m) => [m.name, m]));
    const children = /* @__PURE__ */ new Map();
    const roots = [];
    for (const member of list) {
      if (member.spawnedBy && byName.has(member.spawnedBy)) {
        const bucket = children.get(member.spawnedBy) || [];
        bucket.push(member);
        children.set(member.spawnedBy, bucket);
      } else {
        roots.push(member);
      }
    }
    const order = /* @__PURE__ */ __name((a, b) => (a.depth || 0) - (b.depth || 0) || (a.state === "killed" ? 1 : 0) - (b.state === "killed" ? 1 : 0) || a.name.localeCompare(b.name), "order");
    roots.sort(order);
    const out = [];
    const visit = /* @__PURE__ */ __name((node) => {
      out.push(node);
      const kids = (children.get(node.name) || []).slice().sort(order);
      for (const kid of kids) visit(kid);
    }, "visit");
    for (const root of roots) visit(root);
    return out;
  }
  __name(sortMembersTree, "sortMembersTree");

  // packages/dsh-plugin-agent-mesh/ui/src/components/agent-discovery.ts
  function RediscoverButton(props) {
    const [pending, setPending] = React.useState(false);
    const label = props.label || tr("settings.redetect");
    return h(
      "button",
      {
        type: "button",
        className: "am-btn tiny",
        "data-role": "rediscover-agents",
        disabled: pending,
        "aria-busy": pending ? "true" : void 0,
        title: tr("settings.redetectTitle"),
        onClick: /* @__PURE__ */ __name(async () => {
          setPending(true);
          try {
            await store.rediscoverAdapters();
          } finally {
            setPending(false);
          }
        }, "onClick")
      },
      pending ? tr("settings.detecting") : label
    );
  }
  __name(RediscoverButton, "RediscoverButton");
  function ProbeHint() {
    return h(
      "p",
      { className: "am-notice" },
      tr("settings.discoveryCacheHintBefore"),
      h("code", { className: "am-mono-inline" }, "pnpm probe"),
      tr("settings.discoveryCacheHintAfter")
    );
  }
  __name(ProbeHint, "ProbeHint");
  function SupportedAgentRow(props) {
    const adapter = props.adapter;
    return h(
      "li",
      { className: "am-discovery-item" },
      h(AgentLogo, { adapterId: adapter.id, size: 14 }),
      h("span", { className: "am-discovery-name" }, displayAdapterName(adapter.id, adapter.title)),
      adapter.command ? h("code", { className: "am-mono-inline", title: tr("settings.discoveryCommandTitle") }, adapter.command) : null,
      adapter.notes ? h("span", { className: "am-discovery-note" }, adapter.notes) : null
    );
  }
  __name(SupportedAgentRow, "SupportedAgentRow");
  function AgentDiscoveryGuide(props) {
    const missing = props.adapters.filter((adapter) => !adapter.found);
    const loaded = props.adapters.length > 0;
    return h(
      "section",
      { className: "am-discovery", "aria-label": tr("settings.discoveryAria"), "data-role": "agent-discovery" },
      h(
        "div",
        { className: "am-agent-toolbar" },
        h(
          "strong",
          null,
          loaded ? tr("settings.discoveryNoneUsable") : tr("settings.discoveryNoneFound")
        ),
        h(RediscoverButton, {})
      ),
      h(
        "p",
        { className: "am-notice" },
        loaded ? tr("settings.discoveryInstallHint") : tr("settings.discoveryNoList")
      ),
      missing.length > 0 ? h(
        "ul",
        { className: "am-discovery-list", "aria-label": tr("settings.supportedAgentsAria") },
        ...missing.map((adapter) => h(SupportedAgentRow, { key: adapter.id, adapter }))
      ) : null,
      loaded ? h(ProbeHint) : null
    );
  }
  __name(AgentDiscoveryGuide, "AgentDiscoveryGuide");
  function MissingAgentsHint() {
    return h(
      "div",
      { className: "am-agent-toolbar", "data-role": "missing-agents-hint" },
      h(
        "span",
        { className: "am-notice" },
        tr("settings.discoveryCardHint")
      ),
      h(RediscoverButton, {})
    );
  }
  __name(MissingAgentsHint, "MissingAgentsHint");

  // packages/dsh-plugin-agent-mesh/ui/src/components/board.ts
  var POST_KIND_LABELS = {
    get brief() {
      return tr("swarm.postBrief");
    },
    get directive() {
      return tr("swarm.postDirective");
    },
    get handoff() {
      return tr("swarm.postHandoff");
    },
    get question() {
      return tr("swarm.postQuestion");
    },
    get blocker() {
      return tr("swarm.postBlocker");
    },
    get review_request() {
      return tr("swarm.postReviewRequest");
    },
    get result() {
      return tr("swarm.postResult");
    },
    get ack() {
      return tr("swarm.postAck");
    },
    get status_update() {
      return tr("swarm.postStatusUpdate");
    }
  };
  function BoardAgentCapsule(props) {
    const { name, adapterId, onClick } = props;
    const isHost = !name;
    const isAll = name === "all";
    const label = isHost ? tr("swarm.senderYou") : `@${name}`;
    const tag = onClick ? "button" : "span";
    return h(
      tag,
      {
        ...onClick ? { type: "button", onClick } : {},
        className: "am-board-pill",
        "data-adapter": !isHost && !isAll ? adapterId || "" : "",
        "data-role": isHost ? "host" : isAll ? "all" : "member",
        title: onClick ? tr("swarm.filterByMemberTitle", { label }) : adapterId ? `${label} · ${displayAdapterName(adapterId)}` : label
      },
      !isHost && !isAll && adapterId ? h(AgentFace, { adapterId, size: 14 }) : null,
      h("span", null, label)
    );
  }
  __name(BoardAgentCapsule, "BoardAgentCapsule");
  function SwarmStartForm() {
    const s = useMeshStore();
    const sessions = s.sessions.filter((view) => view.session?.status !== "closed");
    const current = appCtx?.get?.("sessions")?.list?.getSnapshot?.()?.current;
    const preferred = s.coordinatorDefault(current);
    const [picked, setPicked] = React.useState("");
    const [excluded, setExcluded] = React.useState([]);
    const [draftGoal, setDraftGoal] = React.useState(null);
    const [autonomyMode, setAutonomyMode] = React.useState(
      () => readStoredAutonomyMode("autonomous")
    );
    const pickAutonomy = /* @__PURE__ */ __name((value) => {
      if (value === "autonomous" || value === "supervised" || value === "manual_step") {
        setAutonomyMode(value);
        writeStoredAutonomyMode(value);
      }
    }, "pickAutonomy");
    const [pending, setPending] = React.useState(false);
    const adapters = s.adapters.filter((adapter) => adapter.found && adapter.enabled);
    const defaultAdapterOption = adapters[0] ? `adapter:${adapters[0].id}` : "";
    const coordinatorChoice = picked || preferred || sessions[0]?.session?.id || defaultAdapterOption;
    const allowed = adapters.map((adapter) => adapter.id).filter((id) => !excluded.includes(id));
    const goal = draftGoal ?? s.lastUserPrompt(current);
    const submit = /* @__PURE__ */ __name(async () => {
      if (!coordinatorChoice || !goal.trim() || allowed.length === 0 || pending) return;
      setPending(true);
      try {
        const isNewAdapter = coordinatorChoice.startsWith("adapter:");
        const payload = isNewAdapter ? {
          coordinatorAdapterId: coordinatorChoice.slice("adapter:".length),
          ...resolveSessionCwd(appCtx, current) ? { cwd: resolveSessionCwd(appCtx, current) } : {},
          goal: goal.trim(),
          allowedAdapters: allowed,
          autonomyMode
        } : {
          coordinatorSessionId: coordinatorChoice,
          goal: goal.trim(),
          allowedAdapters: allowed,
          autonomyMode
        };
        await s.startSwarm(payload);
        setDraftGoal("");
      } catch (error) {
        s.reportServerError(tr("swarm.startSwarm"), error);
      } finally {
        setPending(false);
      }
    }, "submit");
    if (sessions.length === 0 && adapters.length === 0) {
      return h(
        "div",
        { className: "am-empty-card" },
        h("div", null, tr("swarm.noAgentForSwarm")),
        h("div", { style: { marginTop: "10px" } }, h(RediscoverButton, {}))
      );
    }
    return h(
      "div",
      { className: "am-swarm-start" },
      h(
        "label",
        { className: "am-field" },
        tr("swarm.roleCoordinator"),
        h(
          "select",
          {
            className: "am-select",
            value: coordinatorChoice,
            title: tr("swarm.coordinatorPickerTitle"),
            onChange: /* @__PURE__ */ __name((event) => setPicked(event.target.value), "onChange")
          },
          ...sessions.map(
            (view) => h(
              "option",
              { key: view.session.id, value: view.session.id },
              `${displayAdapterName(view.session.adapterId)} · ${view.session.id.slice(0, 8)}${view.session.id === preferred ? tr("swarm.currentSessionSuffix") : ""}`
            )
          ),
          ...adapters.map(
            (adapter) => h(
              "option",
              { key: `adapter:${adapter.id}`, value: `adapter:${adapter.id}` },
              tr("swarm.newAgentOption", { agent: displayAdapterName(adapter.id, adapter.title) })
            )
          )
        )
      ),
      h(
        "label",
        { className: "am-field" },
        tr("swarm.autonomy"),
        h(
          "select",
          {
            className: "am-select",
            "data-role": "autonomy",
            value: autonomyMode,
            title: tr("swarm.autonomyTitle"),
            onChange: /* @__PURE__ */ __name((event) => pickAutonomy(event.target.value), "onChange")
          },
          h("option", { value: "autonomous" }, tr("swarm.autonomyAutoOption", { label: AUTONOMY_LABELS.autonomous })),
          h("option", { value: "supervised" }, tr("swarm.autonomySupervisedOption", { label: AUTONOMY_LABELS.supervised }))
        )
      ),
      h(
        "div",
        { className: "am-field" },
        tr("swarm.allowedAgents"),
        h(
          "div",
          { className: "am-ctrl-group" },
          ...adapters.map(
            (adapter) => h(
              "button",
              {
                key: adapter.id,
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(!excluded.includes(adapter.id)),
                title: `${displayAdapterName(adapter.id)} · ${adapter.command || ""}`,
                onClick: /* @__PURE__ */ __name(() => setExcluded(
                  (prev) => prev.includes(adapter.id) ? prev.filter((id) => id !== adapter.id) : [...prev, adapter.id]
                ), "onClick")
              },
              displayAdapterName(adapter.id)
            )
          )
        )
      ),
      h(
        "label",
        { className: "am-field" },
        tr("swarm.objective"),
        h("textarea", {
          className: "am-input am-swarm-goal",
          rows: 3,
          value: goal,
          placeholder: tr("swarm.objectivePlaceholder"),
          onChange: /* @__PURE__ */ __name((event) => setDraftGoal(event.target.value), "onChange")
        })
      ),
      h(
        "div",
        { className: "am-footer-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn primary",
            disabled: !coordinatorChoice || !goal.trim() || allowed.length === 0 || Boolean(pending),
            title: tr("swarm.startSwarmTitle"),
            onClick: /* @__PURE__ */ __name(() => void submit(), "onClick")
          },
          pending ? tr("swarm.starting") : tr("swarm.startSwarm")
        )
      )
    );
  }
  __name(SwarmStartForm, "SwarmStartForm");

  // packages/dsh-plugin-agent-mesh/ui/src/components/common.ts
  function StatusPill(props) {
    const tone = props.tone || STATUS_TONES[props.status || ""] || "muted";
    const label = props.label || STATUS_LABELS[props.status || ""] || String(props.status || "");
    return h(
      "span",
      { className: `am-pill ${tone}`, title: props.title || label },
      h("span", { className: `am-dot ${tone}` }),
      props.dotOnly ? null : label
    );
  }
  __name(StatusPill, "StatusPill");
  function NoticeRows(props) {
    const list = props.notices || [];
    if (list.length === 0) return null;
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "4px" } },
      ...list.map(
        (notice) => h(
          "div",
          {
            key: notice.id,
            className: "am-notice-row",
            "data-severity": notice.severity || "info"
          },
          h(
            "div",
            { className: "am-notice-body" },
            h("strong", null, notice.title),
            notice.description ? h("div", null, notice.description) : null
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-chip-x",
              title: tr("common.dismiss"),
              onClick: /* @__PURE__ */ __name(() => props.onDismiss(notice.id), "onClick")
            },
            "×"
          )
        )
      )
    );
  }
  __name(NoticeRows, "NoticeRows");
  function UsageMeter(props) {
    const fmt = /* @__PURE__ */ __name((value) => {
      const count2 = Number(value) || 0;
      return count2 >= 1e3 ? `${(count2 / 1e3).toFixed(count2 >= 1e5 ? 0 : 1)}k` : String(count2);
    }, "fmt");
    const usage2 = props.usage;
    const totals = props.totals;
    const stats = props.stats;
    const totalText = totals ? tr("common.usageTotals", { total: fmt(totals.totalTokens), input: fmt(totals.inputTokens), output: fmt(totals.outputTokens) }) : "";
    if (usage2 && usage2.size > 0) {
      const pct = Math.min(100, Math.round(usage2.used / usage2.size * 100));
      return h(
        "span",
        {
          className: "am-meter",
          title: tr("common.contextUsageTitle", { used: usage2.used, size: usage2.size, cost: usage2.cost ? ` · ${usage2.cost.amount} ${usage2.cost.currency}` : "", totalText })
        },
        h(
          "span",
          { className: "am-meter-bar" },
          h("span", { className: "am-meter-fill", style: { width: `${pct}%` } })
        ),
        h("span", null, `${fmt(usage2.used)} / ${fmt(usage2.size)}`)
      );
    }
    const parts = [];
    if (stats?.turns) parts.push(tr("common.statTurns", { turns: stats.turns }));
    if (stats?.sentChars) parts.push(tr("common.statSent", { chars: fmt(stats.sentChars) }));
    if (stats?.recvChars) parts.push(tr("common.statRecv", { chars: fmt(stats.recvChars) }));
    if (parts.length === 0 && !totals) return null;
    return h(
      "span",
      { className: "am-meter", title: tr("common.usageNotReportedTitle", { totalText }) },
      h("span", null, parts.length ? tr("common.usageNotReportedWith", { parts: parts.join(" · ") }) : tr("common.usageNotReported"))
    );
  }
  __name(UsageMeter, "UsageMeter");
  function useDismissPopover(open, setOpen, wrapRef) {
    React.useEffect(() => {
      if (!open) return void 0;
      const onDoc = /* @__PURE__ */ __name((event) => {
        if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
      }, "onDoc");
      const onKey = /* @__PURE__ */ __name((event) => {
        if (event.key === "Escape") setOpen(false);
      }, "onKey");
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onDoc);
        document.removeEventListener("keydown", onKey);
      };
    }, [open]);
  }
  __name(useDismissPopover, "useDismissPopover");
  var shorten = /* @__PURE__ */ __name((value, max) => {
    const text = String(value ?? "");
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }, "shorten");
  var clock = /* @__PURE__ */ __name((at) => {
    const d = new Date(at);
    const pad = /* @__PURE__ */ __name((n) => String(n).padStart(2, "0"), "pad");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }, "clock");
  function ConnectionIndicator() {
    const sseState = useMeshStore((s) => s.sseState);
    const issue = useMeshStore((s) => s.sseIssue);
    if (sseState !== "error") return null;
    const detail = issue ? tr(`common.${issue}`) : null;
    return h(
      "span",
      { className: "am-conn", role: "status" },
      h(StatusPill, { tone: "warn", label: detail ?? tr("common.sseDownShort"), title: detail ?? sseDownText() })
    );
  }
  __name(ConnectionIndicator, "ConnectionIndicator");
  function ToastItem(props) {
    const toast = props.toast;
    return h(
      "div",
      {
        className: "am-toast am-error-inline",
        "data-level": toast.level,
        role: toast.level === "error" ? "alert" : "status"
      },
      h("span", { className: "am-toast-source" }, toast.source),
      h("span", { className: "am-toast-msg" }, toast.message),
      toast.count > 1 ? h("span", { className: "am-toast-count", title: tr("common.toastCount", { count: toast.count }) }, `×${toast.count}`) : null,
      h("time", { className: "am-toast-time", dateTime: new Date(toast.at).toISOString() }, clock(toast.at)),
      toast.retry ? h(
        "button",
        {
          type: "button",
          className: "am-btn tiny",
          title: tr("common.retryTitle", { source: toast.source }),
          "aria-label": tr("common.retryAria", { source: toast.source }),
          onClick: /* @__PURE__ */ __name(() => void store.retryToast(toast.id), "onClick")
        },
        tr("common.retry")
      ) : null,
      h(
        "button",
        {
          type: "button",
          className: "am-chip-x",
          title: tr("common.close"),
          "aria-label": tr("common.closeToastAria", { source: toast.source }),
          onClick: /* @__PURE__ */ __name(() => store.dismissToast(toast.id), "onClick")
        },
        "×"
      )
    );
  }
  __name(ToastItem, "ToastItem");
  function ToastStack() {
    const [toasts, sseState] = useMeshStore((s) => [s.toasts, s.sseState]);
    if (toasts.length === 0 && sseState !== "error") return null;
    return h(
      "div",
      { className: "am-toasts", "aria-label": tr("common.toastRegionAria") },
      h(ConnectionIndicator),
      ...toasts.map((toast) => h(ToastItem, { key: toast.id, toast }))
    );
  }
  __name(ToastStack, "ToastStack");

  // packages/dsh-plugin-agent-mesh/ui/src/components/switches.ts
  function WorktreeToggle(props) {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    const on = props.mode === "worktree";
    useDismissPopover(open, setOpen, wrapRef);
    const options = [
      {
        id: "inherit",
        title: tr("chat.wsInheritTitle"),
        desc: tr("chat.wsInheritDesc"),
        icon: h(FolderIcon, { size: 14 })
      },
      {
        id: "worktree",
        title: tr("chat.wsIsolatedTitle"),
        desc: tr("chat.wsIsolatedDesc"),
        icon: h(BranchIcon, { size: 14 })
      }
    ];
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          "data-role": "ws-toggle",
          "aria-label": on ? tr("chat.wsIsolatedTitle") : tr("chat.wsInheritTitle"),
          "data-on": String(on),
          title: on ? tr("chat.wsIsolatedHint") : tr("chat.wsInheritHint"),
          onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick")
        },
        on ? h(BranchIcon, { size: 14 }) : h(FolderIcon, { size: 14 }),
        h("span", { className: "am-ws-label" }, on ? tr("chat.wsIsolatedTitle") : tr("chat.wsInheritTitle")),
        h("span", { className: "am-switch-caret" }, open ? "▴" : "▾")
      ),
      open ? h(
        "div",
        { className: "am-cfg-card", "data-open": props.openDirection || "up", role: "menu" },
        ...options.map(
          (opt) => h(
            "button",
            {
              key: opt.id,
              type: "button",
              role: "menuitem",
              className: "am-cfg-opt",
              "data-active": String((props.mode || "inherit") === opt.id),
              "data-value": opt.id,
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onChange(opt.id);
              }, "onClick")
            },
            h("span", { className: "am-cfg-opt-icon" }, opt.icon),
            h(
              "span",
              { className: "am-cfg-opt-body" },
              h("span", { className: "am-cfg-opt-title" }, opt.title),
              h("span", { className: "am-cfg-opt-desc" }, opt.desc)
            ),
            (props.mode || "inherit") === opt.id ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
          )
        )
      ) : null
    );
  }
  __name(WorktreeToggle, "WorktreeToggle");
  function ModelConfigSwitch(props) {
    const {
      caps,
      isProbing,
      disabled,
      title,
      currentModelId,
      currentEffortId,
      currentModeId,
      onModelChange,
      onEffortChange,
      onModeChange
    } = props;
    const [open, setOpen] = React.useState(false);
    const [view, setView] = React.useState("root");
    const wrapRef = React.useRef(null);
    useDismissPopover(open, setOpen, wrapRef);
    const hasModels = Boolean(caps?.models && caps.models.options.length > 0);
    const hasEfforts = Boolean(caps?.efforts && caps.efforts.options.length > 0);
    const hasModes = Boolean(caps?.modes && caps.modes.options.length > 0);
    if (!hasModels && !hasEfforts && !hasModes) {
      return isProbing ? h("span", { className: "am-notice" }, tr("chat.loadingModels")) : null;
    }
    const activeModelOpt = hasModels ? caps.models.options.find((o) => o.id === currentModelId) || caps.models.options[0] : null;
    const activeEffortOpt = hasEfforts ? caps.efforts.options.find((o) => o.id === currentEffortId) || caps.efforts.options[0] : null;
    const activeModeOpt = hasModes ? caps.modes.options.find((o) => o.id === currentModeId) || caps.modes.options[0] : null;
    const modelLabel = activeModelOpt ? activeModelOpt.label || activeModelOpt.id : tr("chat.defaultModel");
    const effortLabel = activeEffortOpt ? localizeOption(EFFORT_LABELS, activeEffortOpt.id, activeEffortOpt.label) : "";
    const modeLabel = activeModeOpt ? localizeOption(MODE_LABELS, activeModeOpt.id, activeModeOpt.label) : "";
    const toggleOpen = /* @__PURE__ */ __name(() => {
      if (disabled) return;
      setOpen((prev) => {
        if (!prev) setView("root");
        return !prev;
      });
    }, "toggleOpen");
    const renderModelOptions = /* @__PURE__ */ __name(() => {
      const grouped = /* @__PURE__ */ new Map();
      const ungrouped = [];
      for (const opt of caps.models.options) {
        if (opt.group) {
          if (!grouped.has(opt.group)) grouped.set(opt.group, []);
          grouped.get(opt.group).push(opt);
        } else {
          ungrouped.push(opt);
        }
      }
      const renderItem = /* @__PURE__ */ __name((opt) => h(
        "button",
        {
          key: opt.id,
          type: "button",
          role: "menuitem",
          className: "am-cfg-opt",
          "data-active": String(opt.id === (activeModelOpt?.id || "")),
          "data-value": opt.id,
          onClick: /* @__PURE__ */ __name(() => {
            setOpen(false);
            setView("root");
            onModelChange(opt.id);
          }, "onClick")
        },
        h(
          "span",
          { className: "am-cfg-opt-body" },
          h("span", { className: "am-cfg-opt-title" }, opt.label || opt.id),
          opt.description ? h("span", { className: "am-cfg-opt-desc" }, opt.description) : null
        ),
        opt.id === (activeModelOpt?.id || "") ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
      ), "renderItem");
      const rows = ungrouped.map(renderItem);
      for (const [groupName, items] of grouped.entries()) {
        rows.push(h("div", { key: `g:${groupName}`, className: "am-cfg-group" }, groupName));
        for (const item of items) rows.push(renderItem(item));
      }
      return rows;
    }, "renderModelOptions");
    return h(
      "div",
      { className: "am-switch-wrap", "data-role": "model-switch", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          "data-role": "model-trigger",
          disabled: Boolean(disabled),
          title: title || tr("chat.modelSettingsTitle"),
          onClick: toggleOpen
        },
        h(
          "span",
          { className: "am-model-label" },
          hasModels ? shorten(modelLabel, 24) : hasModes ? modeLabel : tr("chat.configure")
        ),
        hasEfforts && effortLabel ? h("span", { className: "am-cfg-trigger-effort" }, effortLabel) : null,
        h("span", { className: "am-switch-caret" }, open && !disabled ? "▾" : "⌃")
      ),
      open && !disabled ? h(
        "div",
        { className: "am-cfg-card", role: "menu", "aria-label": tr("chat.modelSettingsAria") },
        view === "root" ? h(
          React.Fragment,
          null,
          hasModels ? h(
            "button",
            {
              type: "button",
              className: "am-cfg-row",
              onClick: /* @__PURE__ */ __name(() => setView("model"), "onClick")
            },
            h("span", null, tr("chat.model")),
            h(
              "span",
              { className: "am-cfg-val" },
              h("span", null, modelLabel),
              h("span", { "aria-hidden": true }, "›")
            )
          ) : null,
          hasEfforts ? h(
            "button",
            {
              type: "button",
              className: "am-cfg-row",
              onClick: /* @__PURE__ */ __name(() => setView("effort"), "onClick")
            },
            h("span", null, tr("chat.reasoningLevel")),
            h(
              "span",
              { className: "am-cfg-val" },
              h("span", null, effortLabel),
              h("span", { "aria-hidden": true }, "›")
            )
          ) : null,
          hasModes ? h(
            "button",
            {
              type: "button",
              className: "am-cfg-row",
              onClick: /* @__PURE__ */ __name(() => setView("mode"), "onClick")
            },
            h("span", null, tr("chat.runMode")),
            h(
              "span",
              { className: "am-cfg-val" },
              h("span", null, modeLabel),
              h("span", { "aria-hidden": true }, "›")
            )
          ) : null
        ) : null,
        view === "model" && hasModels ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-cfg-subhead" },
            h(
              "button",
              { type: "button", className: "am-cfg-back", onClick: /* @__PURE__ */ __name(() => setView("root"), "onClick") },
              "‹"
            ),
            h("span", null, tr("chat.selectModel"))
          ),
          h("div", { className: "am-cfg-list" }, ...renderModelOptions())
        ) : null,
        view === "effort" && hasEfforts ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-cfg-subhead" },
            h(
              "button",
              { type: "button", className: "am-cfg-back", onClick: /* @__PURE__ */ __name(() => setView("root"), "onClick") },
              "‹"
            ),
            h("span", null, tr("chat.reasoningLevel"))
          ),
          h(
            "div",
            { className: "am-cfg-list" },
            ...caps.efforts.options.map(
              (opt) => h(
                "button",
                {
                  key: opt.id,
                  type: "button",
                  role: "menuitem",
                  className: "am-cfg-opt",
                  "data-active": String(opt.id === (activeEffortOpt?.id || "")),
                  "data-value": opt.id,
                  onClick: /* @__PURE__ */ __name(() => {
                    setOpen(false);
                    setView("root");
                    onEffortChange(opt.id);
                  }, "onClick")
                },
                h(
                  "span",
                  { className: "am-cfg-opt-body" },
                  h(
                    "span",
                    { className: "am-cfg-opt-title" },
                    localizeOption(EFFORT_LABELS, opt.id, opt.label)
                  ),
                  opt.description ? h("span", { className: "am-cfg-opt-desc" }, opt.description) : null
                ),
                opt.id === (activeEffortOpt?.id || "") ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
              )
            )
          )
        ) : null,
        view === "mode" && hasModes ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-cfg-subhead" },
            h(
              "button",
              { type: "button", className: "am-cfg-back", onClick: /* @__PURE__ */ __name(() => setView("root"), "onClick") },
              "‹"
            ),
            h("span", null, tr("chat.runMode"))
          ),
          h(
            "div",
            { className: "am-cfg-list" },
            ...caps.modes.options.map(
              (m) => h(
                "button",
                {
                  key: m.id,
                  type: "button",
                  role: "menuitem",
                  className: "am-cfg-opt",
                  "data-active": String(m.id === (activeModeOpt?.id || "")),
                  "data-value": m.id,
                  onClick: /* @__PURE__ */ __name(() => {
                    setOpen(false);
                    setView("root");
                    onModeChange(m.id);
                  }, "onClick")
                },
                h(
                  "span",
                  { className: "am-cfg-opt-body" },
                  h(
                    "span",
                    { className: "am-cfg-opt-title" },
                    localizeOption(MODE_LABELS, m.id, m.label)
                  ),
                  m.description ? h("span", { className: "am-cfg-opt-desc" }, m.description) : null
                ),
                m.id === (activeModeOpt?.id || "") ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
              )
            )
          )
        ) : null
      ) : null
    );
  }
  __name(ModelConfigSwitch, "ModelConfigSwitch");
  function PermissionSwitch(props) {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    useDismissPopover(open, setOpen, wrapRef);
    const current = PERMISSION_POLICY_OPTIONS.find((p) => p.id === props.value) || PERMISSION_POLICY_OPTIONS[1];
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          "data-permission": current.id,
          disabled: Boolean(props.disabled),
          title: props.title || tr("chat.toolPermissionTitle", { label: current.label }),
          onClick: /* @__PURE__ */ __name(() => {
            if (!props.disabled) setOpen((v) => !v);
          }, "onClick")
        },
        h(ShieldIcon, { size: 14 }),
        h("span", { className: "am-perm-label" }, current.shortLabel),
        h("span", { className: "am-switch-caret" }, open && !props.disabled ? "▴" : "▾")
      ),
      open && !props.disabled ? h(
        "div",
        { className: "am-cfg-card", role: "menu", "aria-label": tr("chat.toolPermissionAria") },
        ...PERMISSION_POLICY_OPTIONS.map((p) => {
          const optDisabled = Boolean(props.disabledPolicies?.includes(p.id));
          return h(
            "button",
            {
              key: p.id,
              type: "button",
              role: "menuitem",
              className: "am-cfg-opt",
              disabled: optDisabled,
              title: optDisabled ? props.disabledReason || tr("chat.cappedBySwarm") : void 0,
              "data-active": String(p.id === current.id),
              "data-value": p.id,
              onClick: /* @__PURE__ */ __name(() => {
                if (optDisabled) return;
                setOpen(false);
                props.onChange(p.id);
              }, "onClick")
            },
            h(
              "span",
              { className: "am-cfg-opt-body" },
              h("span", { className: "am-cfg-opt-title" }, p.label),
              p.desc ? h("span", { className: "am-cfg-opt-desc" }, p.desc) : null
            ),
            p.id === current.id ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
          );
        })
      ) : null
    );
  }
  __name(PermissionSwitch, "PermissionSwitch");
  function AgentSwitch(props) {
    const adapters = useMeshStore((s) => s.adapters);
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    const external = adapters.filter((a) => a.found && a.enabled && a.id !== "dsh");
    const current = props.current || "dsh";
    React.useEffect(() => {
      if (!open) return void 0;
      const onDoc = /* @__PURE__ */ __name((event) => {
        if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
      }, "onDoc");
      const onKey = /* @__PURE__ */ __name((event) => {
        if (event.key === "Escape") setOpen(false);
      }, "onKey");
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onDoc);
        document.removeEventListener("keydown", onKey);
      };
    }, [open]);
    if (external.length === 0) return null;
    const options = [
      { id: "dsh", title: displayAdapterName("dsh") },
      ...external.map((a) => ({ id: a.id, title: displayAdapterName(a.id, a.title) }))
    ];
    return h(
      "div",
      { className: "am-switch-wrap", ref: wrapRef },
      h(
        "button",
        {
          type: "button",
          className: "am-switch",
          "aria-label": displayAdapterName(current),
          title: tr("chat.switchAgentTitle", { agent: displayAdapterName(current) }),
          onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick")
        },
        h(AgentFace, { adapterId: current, size: 28 }),
        h("span", { className: "am-switch-label" }, displayAdapterName(current)),
        h("span", { className: "am-switch-caret" }, "▾")
      ),
      open ? h(
        "div",
        { className: "am-menu", "data-open": props.openDirection || "up", role: "menu" },
        ...options.map(
          (opt) => h(
            "button",
            {
              key: opt.id,
              type: "button",
              role: "menuitem",
              className: "am-menu-item",
              "data-active": String(current === opt.id),
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onPick(opt.id, wrapRef.current);
              }, "onClick")
            },
            h(AgentFace, { adapterId: opt.id, size: 32 }),
            h("span", { className: "am-menu-label" }, opt.title),
            current === opt.id ? h("span", { className: "am-menu-check", "aria-hidden": true }, "✓") : null
          )
        ),
        props.onEnd ? h(
          React.Fragment,
          null,
          h("div", { className: "am-menu-sep" }),
          h(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "am-menu-item am-menu-danger",
              title: tr("chat.endExternalTitle"),
              onClick: /* @__PURE__ */ __name(() => {
                setOpen(false);
                props.onEnd();
              }, "onClick")
            },
            h("span", { className: "am-menu-label" }, tr("chat.endExternalSession"))
          )
        ) : null
      ) : null
    );
  }
  __name(AgentSwitch, "AgentSwitch");

  // packages/dsh-plugin-agent-mesh/ui/src/components/runtime-phase.ts
  var labels = {
    get ready() {
      return tr("chat.phaseReady");
    },
    get running() {
      return tr("chat.phaseRunning");
    },
    get awaiting_approval() {
      return tr("chat.phaseAwaitingApproval");
    },
    get initializing() {
      return tr("chat.phaseInitializing");
    },
    get closed() {
      return tr("chat.phaseClosed");
    },
    get error() {
      return tr("chat.phaseError");
    },
    get missing() {
      return tr("chat.phaseMissing");
    },
    get unbound() {
      return tr("chat.phaseUnbound");
    },
    get parked() {
      return tr("chat.phaseParked");
    },
    get starting() {
      return tr("common.statusSpawning");
    }
  };
  function sessionPill(view, fallback) {
    const status = view?.session.status;
    const phase = status === "closed" || status === "error" ? status : view?.phase ?? fallback;
    if (!phase || !labels[phase]) return status ? h(StatusPill, { status }) : null;
    const tone = phase === "missing" ? "err" : phase === "awaiting_approval" || phase === "initializing" || phase === "starting" ? "warn" : void 0;
    return h(StatusPill, { status: phase, tone, label: labels[phase], title: tr("chat.phaseTitle", { label: labels[phase] }) });
  }
  __name(sessionPill, "sessionPill");
  function recoveryNode(detail, member) {
    const phase = detail?.memberPhases?.[member.name];
    return Boolean(detail?.coldResume && !member.sessionId && member.state === "waiting" && (phase === "parked" || phase === "starting" || !phase && !member.brief));
  }
  __name(recoveryNode, "recoveryNode");
  function memberStartup(s, swarmId, name) {
    if (!swarmId) return void 0;
    const matches = /* @__PURE__ */ __name((job) => job.swarmId === swarmId && job.memberName === name, "matches");
    return s?.startup?.waiting?.find(matches) ?? s?.startup?.running?.find(matches);
  }
  __name(memberStartup, "memberStartup");
  function memberPill(s, detail, member) {
    if (member.state === "proposed" || member.state === "killed") return null;
    const view = member.sessionId ? s?.sessions?.find((v) => v.session.id === member.sessionId) : void 0;
    const job = memberStartup(s, detail?.swarm.id, member.name);
    if (job && "blockedBy" in job) return h(StatusPill, { status: "queued", label: job.blockedBy === "adapter_limit" ? tr("chat.queuedAdapterFull") : tr("chat.queuedGlobalFull") });
    const fallback = job ? "starting" : detail?.memberPhases?.[member.name];
    if (fallback === "starting" && member.state === "spawning") return null;
    return sessionPill(view, member.sessionId && fallback === "parked" ? void 0 : fallback);
  }
  __name(memberPill, "memberPill");

  // packages/dsh-plugin-agent-mesh/ui/src/components/approval-card.ts
  var APPROVAL_SUMMARY_MAX_CHARS = 96;
  var PERMISSION_KIND_KEYS = {
    execute: "chat.permKindExecute",
    edit: "chat.permKindEdit",
    delete: "chat.permKindDelete",
    read: "chat.permKindRead",
    search: "chat.permKindSearch",
    fetch: "chat.permKindFetch",
    move: "chat.permKindMove"
  };
  function permissionKindLabel(kind) {
    const key = String(kind || "").trim().toLowerCase();
    const labelKey = PERMISSION_KIND_KEYS[key];
    return labelKey ? tr(labelKey) : tr("chat.permKindFallback");
  }
  __name(permissionKindLabel, "permissionKindLabel");
  function summarizeApprovalTitle(title) {
    const raw = String(title || "").trim() || tr("chat.permissionRequest");
    const singleLine = raw.replace(/\s+/g, " ");
    if (raw.includes("\n") || singleLine.length > APPROVAL_SUMMARY_MAX_CHARS) {
      return {
        summary: `${singleLine.slice(0, APPROVAL_SUMMARY_MAX_CHARS - 1)}…`,
        detail: raw
      };
    }
    return { summary: singleLine, detail: null };
  }
  __name(summarizeApprovalTitle, "summarizeApprovalTitle");
  function filterSessionApprovals(approvals, sessionId, adapterId, busy) {
    if (sessionId) {
      return approvals.filter((entry) => entry.sessionId === sessionId);
    }
    if (busy) {
      return approvals.filter((entry) => entry.sessionId === "pending" && entry.adapterId === adapterId);
    }
    return [];
  }
  __name(filterSessionApprovals, "filterSessionApprovals");
  function ApprovalCard(props) {
    const ap = props.approval;
    const [expanded, setExpanded] = React.useState(false);
    const { summary, detail } = summarizeApprovalTitle(ap.title);
    return h(
      "div",
      {
        className: "am-approval-row",
        "data-kind": ap.kind || "other",
        "data-expanded": String(expanded)
      },
      h(
        "div",
        { className: "am-approval-head" },
        h(AgentFace, { adapterId: ap.adapterId, size: 16 }),
        h("strong", { className: "am-approval-agent" }, displayAdapterName(ap.adapterId)),
        h(
          "span",
          { className: "am-approval-kind", "data-kind": ap.kind || "other" },
          permissionKindLabel(ap.kind)
        ),
        h("span", { className: "am-approval-summary", title: ap.title }, summary),
        detail ? h(
          "button",
          {
            type: "button",
            className: "am-approval-toggle",
            "aria-expanded": String(expanded),
            onClick: /* @__PURE__ */ __name(() => setExpanded((value) => !value), "onClick")
          },
          expanded ? tr("chat.collapseCommand") : tr("chat.showFullContent")
        ) : null
      ),
      expanded && detail ? h("pre", { className: "am-approval-detail" }, detail) : null,
      h(
        "div",
        { className: "am-ctrl-group am-approval-actions" },
        ...(ap.options || []).map((opt) => {
          const optKind = String(opt.kind || "");
          const toneClass = optKind.startsWith("allow") ? "primary" : optKind.startsWith("reject") ? "danger" : "";
          return h(
            "button",
            {
              key: opt.optionId,
              type: "button",
              className: `am-btn tiny${toneClass ? ` ${toneClass}` : ""}`,
              disabled: props.busy,
              onClick: /* @__PURE__ */ __name(() => props.onDecide(ap.id, { outcome: "selected", optionId: opt.optionId }), "onClick")
            },
            opt.name || opt.optionId
          );
        }),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            disabled: props.busy,
            onClick: /* @__PURE__ */ __name(() => props.onDecide(ap.id, { outcome: "cancelled" }), "onClick")
          },
          tr("common.cancel")
        )
      )
    );
  }
  __name(ApprovalCard, "ApprovalCard");
  function ApprovalQueueRows(props) {
    const approvals = props.approvals || [];
    const [submittingId, setSubmittingId] = React.useState("");
    if (approvals.length === 0) return null;
    const decide = /* @__PURE__ */ __name(async (approvalId, payload) => {
      setSubmittingId(approvalId);
      try {
        await decideApproval(approvalId, payload);
        store.clearErrors(tr("chat.submitApproval"));
      } catch (error) {
        store.reportError(tr("chat.submitApproval"), error, { retry: /* @__PURE__ */ __name(() => decide(approvalId, payload), "retry") });
      } finally {
        setSubmittingId((current) => current === approvalId ? "" : current);
      }
      if (store.sseState !== "open") await store.refreshState();
    }, "decide");
    return h(
      "div",
      { className: "am-approval-list" },
      ...approvals.map(
        (ap) => h(ApprovalCard, {
          key: ap.id,
          approval: ap,
          busy: submittingId === ap.id,
          onDecide: /* @__PURE__ */ __name((id, payload) => void decide(id, payload), "onDecide")
        })
      )
    );
  }
  __name(ApprovalQueueRows, "ApprovalQueueRows");

  // packages/dsh-plugin-agent-mesh/ui/src/turn-timer.ts
  var MAX_TRACKED_TURNS = 400;
  var startedAtByTurn = /* @__PURE__ */ new Map();
  var durationByTurn = /* @__PURE__ */ new Map();
  function timerKey(scope, turnKey) {
    return `${scope}\0${turnKey}`;
  }
  __name(timerKey, "timerKey");
  function remember(map, key, value) {
    map.delete(key);
    map.set(key, value);
    if (map.size <= MAX_TRACKED_TURNS) return;
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  }
  __name(remember, "remember");
  function noteTurnActive(scope, turnKey, now = Date.now()) {
    const key = timerKey(scope, turnKey);
    const existing = startedAtByTurn.get(key);
    if (existing !== void 0) return existing;
    remember(startedAtByTurn, key, now);
    return now;
  }
  __name(noteTurnActive, "noteTurnActive");
  function noteTurnFinished(scope, turnKey, now = Date.now()) {
    const key = timerKey(scope, turnKey);
    const start = startedAtByTurn.get(key);
    if (start === void 0) return void 0;
    startedAtByTurn.delete(key);
    const elapsed2 = Math.max(0, now - start);
    if (elapsed2 > 0) remember(durationByTurn, key, elapsed2);
    return elapsed2;
  }
  __name(noteTurnFinished, "noteTurnFinished");
  function turnStartedAt(scope, turnKey) {
    return startedAtByTurn.get(timerKey(scope, turnKey));
  }
  __name(turnStartedAt, "turnStartedAt");
  function measuredTurnDuration(scope, turnKey) {
    return durationByTurn.get(timerKey(scope, turnKey));
  }
  __name(measuredTurnDuration, "measuredTurnDuration");
  function resetTurnTimers() {
    startedAtByTurn.clear();
    durationByTurn.clear();
  }
  __name(resetTurnTimers, "resetTurnTimers");
  var turnTimers = {
    reset: resetTurnTimers,
    noteActive: noteTurnActive,
    noteFinished: noteTurnFinished,
    startedAt: turnStartedAt,
    duration: measuredTurnDuration
  };

  // packages/dsh-plugin-agent-mesh/ui/src/markdown.ts
  var MARKDOWN_CACHE_MAX = 512;
  var markdownBlocksCache = /* @__PURE__ */ new Map();
  var HOST_MARKDOWN_LABELS = {
    code: {
      get copyLabel() {
        return tr("chat.copy");
      },
      get copiedLabel() {
        return tr("chat.copied");
      },
      toolbarLabels: {
        get codeLabel() {
          return tr("chat.code");
        },
        get wrapLabel() {
          return tr("chat.wrapLines");
        },
        get unwrapLabel() {
          return tr("chat.unwrapLines");
        }
      }
    },
    footnotes: ""
  };
  function tokenizeInline(text) {
    const tokens = [];
    const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
    let last = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) tokens.push(text.slice(last, match.index));
      const token = match[0];
      if (token.startsWith("`")) {
        tokens.push({ t: "code", v: token.slice(1, -1) });
      } else if (token.startsWith("**")) {
        tokens.push({ t: "bold", v: token.slice(2, -2) });
      } else {
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
        tokens.push({ t: "link", v: link[1], href: link[2] });
      }
      last = match.index + token.length;
    }
    if (last < text.length) tokens.push(text.slice(last));
    return tokens;
  }
  __name(tokenizeInline, "tokenizeInline");
  function parseMarkdownBlocks(rawText, keyOffset = 0) {
    const key = String(rawText || "").replace(/\n+$/, "");
    const cacheKey = `${keyOffset}\0${key}`;
    const hit = markdownBlocksCache.get(cacheKey);
    if (hit) {
      markdownBlocksCache.delete(cacheKey);
      markdownBlocksCache.set(cacheKey, hit);
      return hit;
    }
    const parsed = [];
    const lines = key.split("\n");
    let buffer = [];
    let fence = null;
    let fenceLines = [];
    const flushParagraph = /* @__PURE__ */ __name((keyPrefix) => {
      if (buffer.length === 0) return;
      while (buffer.length > 0 && buffer[buffer.length - 1] === "") buffer.pop();
      if (buffer.length === 0) return;
      const paragraphs = buffer.join("\n").split(/\n{2,}/);
      for (const [pIndex, para] of paragraphs.entries()) {
        if (para.length === 0) continue;
        const pieces = para.split("\n");
        let firstLine = 0;
        while (firstLine < pieces.length && pieces[firstLine].length === 0) firstLine += 1;
        if (firstLine === pieces.length) continue;
        const cleanPieces = pieces.slice(firstLine);
        const blockKey = `${keyPrefix}-p${pIndex}`;
        if (cleanPieces.length === 1) {
          if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(cleanPieces[0])) {
            parsed.push({ type: "hr", key: blockKey, lines: [] });
            continue;
          }
          const heading = /^\s*(#{1,6})\s+(.+?)\s*#*$/.exec(cleanPieces[0]);
          if (heading) {
            parsed.push({
              type: "heading",
              level: Math.min(6, Math.max(1, heading[1].length)),
              key: blockKey,
              lines: [tokenizeInline(heading[2])]
            });
            continue;
          }
        }
        if (cleanPieces.every((line) => /^\s*[-*+]\s+/.test(line))) {
          parsed.push({
            type: "list",
            ordered: false,
            key: blockKey,
            lines: cleanPieces.map((line) => tokenizeInline(line.replace(/^\s*[-*+]\s+/, "")))
          });
          continue;
        }
        if (cleanPieces.every((line) => /^\s*\d+\.\s+/.test(line))) {
          parsed.push({
            type: "list",
            ordered: true,
            key: blockKey,
            lines: cleanPieces.map((line) => tokenizeInline(line.replace(/^\s*\d+\.\s+/, "")))
          });
          continue;
        }
        if (cleanPieces.every((line) => /^\s*>/.test(line))) {
          parsed.push({
            type: "quote",
            key: blockKey,
            lines: cleanPieces.map((line) => tokenizeInline(line.replace(/^\s*>\s?/, "")))
          });
          continue;
        }
        parsed.push({
          type: "para",
          key: blockKey,
          lines: cleanPieces.map((piece) => tokenizeInline(piece))
        });
      }
      buffer = [];
    }, "flushParagraph");
    for (const [lineIndex, line] of lines.entries()) {
      const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
      if (fenceMatch) {
        if (fence === null) {
          flushParagraph(`b${lineIndex}`);
          fence = fenceMatch[1] || "";
          fenceLines = [];
        } else {
          parsed.push({ type: "code", key: `code-${lineIndex}`, code: fenceLines.join("\n") });
          fence = null;
          fenceLines = [];
        }
        continue;
      }
      if (fence !== null) {
        fenceLines.push(line);
        continue;
      }
      buffer.push(line);
    }
    if (fence !== null) {
      parsed.push({ type: "code", key: "code-open", code: fenceLines.join("\n") });
    }
    flushParagraph("tail");
    parsed.forEach((block, index) => {
      block.key = `md-${keyOffset + index}`;
    });
    markdownBlocksCache.set(cacheKey, parsed);
    if (markdownBlocksCache.size > MARKDOWN_CACHE_MAX) {
      const oldest = markdownBlocksCache.keys().next();
      if (!oldest.done) markdownBlocksCache.delete(oldest.value);
    }
    return parsed;
  }
  __name(parseMarkdownBlocks, "parseMarkdownBlocks");
  function lastSafeEnd(text, from) {
    let fence = null;
    let safe = from;
    let lineStart = from;
    for (; ; ) {
      const newline = text.indexOf("\n", lineStart);
      if (newline < 0) break;
      const line = text.slice(lineStart, newline);
      const fenceMatch = /^\s*```(\w*)\s*$/.exec(line);
      if (fenceMatch) {
        if (fence === null) {
          fence = fenceMatch[1] || "";
        } else {
          fence = null;
          safe = newline + 1;
        }
      } else if (fence === null && line.length === 0) {
        safe = newline + 1;
      }
      lineStart = newline + 1;
    }
    return safe;
  }
  __name(lastSafeEnd, "lastSafeEnd");
  function parseMarkdownProgress(text, previous) {
    const raw = String(text ?? "");
    if (previous && raw.startsWith(previous.text)) {
      let safeEnd2 = previous.safeEnd;
      let stable2 = previous.stable;
      const grownTo = lastSafeEnd(raw, safeEnd2);
      if (grownTo > safeEnd2) {
        stable2 = stable2.concat(parseMarkdownBlocks(raw.slice(safeEnd2, grownTo), stable2.length));
        safeEnd2 = grownTo;
      }
      const tail2 = parseMarkdownBlocks(raw.slice(safeEnd2), stable2.length);
      return { text: raw, safeEnd: safeEnd2, stable: stable2, blocks: stable2.concat(tail2) };
    }
    const safeEnd = lastSafeEnd(raw, 0);
    const stable = safeEnd > 0 ? parseMarkdownBlocks(raw.slice(0, safeEnd), 0) : [];
    const tail = parseMarkdownBlocks(raw.slice(safeEnd), stable.length);
    return { text: raw, safeEnd, stable, blocks: stable.concat(tail) };
  }
  __name(parseMarkdownProgress, "parseMarkdownProgress");
  function renderTokens(tokens, keyPrefix) {
    return tokens.map((tok, index) => {
      if (typeof tok === "string") return tok;
      if (tok.t === "code") return h("code", { key: `${keyPrefix}-${index}` }, tok.v);
      if (tok.t === "bold") return h("strong", { key: `${keyPrefix}-${index}` }, tok.v);
      return h(
        "a",
        { key: `${keyPrefix}-${index}`, href: tok.href, target: "_blank", rel: "noreferrer" },
        tok.v
      );
    });
  }
  __name(renderTokens, "renderTokens");
  function CopyCodeButton(props) {
    const [copied, setCopied] = React.useState(false);
    const copy = /* @__PURE__ */ __name(() => {
      try {
        navigator?.clipboard?.writeText?.(props.code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      } catch {
      }
    }, "copy");
    return h(
      "button",
      { type: "button", className: "am-code-copy", title: tr("chat.copyCode"), onClick: copy },
      copied ? tr("chat.copied") : tr("chat.copy")
    );
  }
  __name(CopyCodeButton, "CopyCodeButton");
  function streamCaret(key) {
    return h("span", { key, className: "am-stream-caret", "aria-hidden": "true" });
  }
  __name(streamCaret, "streamCaret");
  var MarkdownBlockInner = /* @__PURE__ */ __name(function MarkdownBlock(props) {
    const block = props.block;
    if (block.type === "code") {
      return h(
        "div",
        { className: "am-code-wrap" },
        h("pre", null, h("code", null, block.code, props.caret ? streamCaret("stream-caret") : null)),
        h(CopyCodeButton, { code: block.code })
      );
    }
    if (block.type === "hr") {
      return h("hr");
    }
    if (block.type === "heading") {
      const tag = `h${block.level}`;
      return h(
        tag,
        null,
        ...renderTokens(block.lines[0] || [], `${block.key}-h`),
        props.caret ? streamCaret("stream-caret") : null
      );
    }
    if (block.type === "list") {
      const tag = block.ordered ? "ol" : "ul";
      const lastLine = block.lines.length - 1;
      return h(
        tag,
        null,
        ...block.lines.map(
          (lineTokens, lineIndex) => h(
            "li",
            { key: `${block.key}-${lineIndex}` },
            ...renderTokens(lineTokens, `${block.key}-${lineIndex}`),
            props.caret && lineIndex === lastLine ? streamCaret("stream-caret") : null
          )
        )
      );
    }
    if (block.type === "quote") {
      return h(
        "blockquote",
        null,
        ...block.lines.map(
          (lineTokens, lineIndex) => lineIndex === 0 ? renderTokens(lineTokens, `${block.key}-${lineIndex}`) : h(
            React.Fragment,
            { key: `${block.key}-${lineIndex}` },
            h("br"),
            ...renderTokens(lineTokens, `${block.key}-${lineIndex}`)
          )
        ),
        props.caret ? streamCaret("stream-caret") : null
      );
    }
    return h(
      "p",
      null,
      ...block.lines.map(
        (lineTokens, lineIndex) => lineIndex === 0 ? renderTokens(lineTokens, `${block.key}-${lineIndex}`) : h(
          React.Fragment,
          { key: `${block.key}-${lineIndex}` },
          h("br"),
          ...renderTokens(lineTokens, `${block.key}-${lineIndex}`)
        )
      ),
      props.caret ? streamCaret("stream-caret") : null
    );
  }, "MarkdownBlock");
  var markdownBlockMemo = null;
  function getMarkdownBlock() {
    return markdownBlockMemo ??= memoComponent(MarkdownBlockInner);
  }
  __name(getMarkdownBlock, "getMarkdownBlock");
  var MarkdownInner = /* @__PURE__ */ __name(function Markdown(props) {
    const progressRef = React.useRef(null);
    const HostMarkdownText = getHostMarkdownText();
    if (HostMarkdownText) {
      if (!props.text && props.streaming) {
        return h("div", { className: "am-md" }, h("p", null, streamCaret("stream-caret")));
      }
      return h(
        "div",
        { className: "am-md-host" },
        h(HostMarkdownText, { text: props.text, labels: HOST_MARKDOWN_LABELS }),
        props.streaming ? streamCaret("stream-caret") : null
      );
    }
    const progress = parseMarkdownProgress(props.text, progressRef.current);
    progressRef.current = progress;
    if (progress.blocks.length === 0 && props.streaming) {
      return h("div", { className: "am-md" }, h("p", null, streamCaret("stream-caret")));
    }
    const lastIndex = progress.blocks.length - 1;
    return h(
      "div",
      { className: "am-md" },
      ...progress.blocks.map(
        (block, index) => h(getMarkdownBlock(), {
          key: block.key,
          block,
          caret: Boolean(props.streaming) && index === lastIndex
        })
      )
    );
  }, "Markdown");
  var markdownMemo = null;
  function getMarkdown() {
    return markdownMemo ??= memoComponent(MarkdownInner);
  }
  __name(getMarkdown, "getMarkdown");
  var ThoughtBlockInner = /* @__PURE__ */ __name(function ThoughtBlock(props) {
    const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
    const label = props.streaming ? open ? tr("chat.thinkingOpen") : tr("chat.thinkingClosed") : open ? tr("chat.thinkingCollapse") : tr("chat.thinkingDone");
    return h(
      "div",
      { className: "am-think" },
      h(
        "button",
        { type: "button", className: "am-think-toggle", onClick: /* @__PURE__ */ __name(() => setOpen((v) => !v), "onClick") },
        label
      ),
      open ? h("div", { className: "am-think-body" }, props.text) : null
    );
  }, "ThoughtBlock");
  var thoughtMemo = null;
  function getThoughtBlock() {
    return thoughtMemo ??= memoComponent(ThoughtBlockInner);
  }
  __name(getThoughtBlock, "getThoughtBlock");

  // packages/dsh-plugin-agent-mesh/ui/src/prompt.ts
  var uid = /* @__PURE__ */ __name(() => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, "uid");
  var MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
  var TEXT_LIKE = /\.(txt|md|markdown|json|jsonc|ya?ml|toml|ini|cfg|conf|csv|tsv|log|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|graphql|env)$/i;
  function shortPath(value) {
    const parts = String(value || "").replace(/\\/g, "/").split("/").filter(Boolean);
    return parts.length <= 2 ? String(value || "") : `…/${parts.slice(-2).join("/")}`;
  }
  __name(shortPath, "shortPath");
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(tr("chat.readFileFailed", { name: file.name })));
      reader.onload = () => {
        const result = String(reader.result || "");
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.readAsDataURL(file);
    });
  }
  __name(readFileAsBase64, "readFileAsBase64");
  function hostPathFor(file) {
    try {
      const bridge = globalThis.__DSH_HOST_PATHS__;
      const path = bridge?.pathFor?.(file);
      return typeof path === "string" && path ? path : "";
    } catch (error) {
      console.warn("[agent-mesh] host path lookup failed:", error);
      return "";
    }
  }
  __name(hostPathFor, "hostPathFor");
  function toFileUri(filePath) {
    const normalized = String(filePath).replace(/\\/g, "/");
    return `file://${encodeURI(normalized.startsWith("/") ? normalized : `/${normalized}`)}`;
  }
  __name(toFileUri, "toFileUri");
  function relativeMention(filePath, cwd) {
    const norm = /* @__PURE__ */ __name((value) => String(value || "").replace(/\\/g, "/").replace(/\/+$/, ""), "norm");
    const target = norm(filePath);
    const root = norm(cwd);
    if (root && target.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
      return target.slice(root.length + 1);
    }
    return target;
  }
  __name(relativeMention, "relativeMention");
  function formatMention(relPath) {
    return /\s/.test(relPath) ? `@"${relPath}"` : `@${relPath}`;
  }
  __name(formatMention, "formatMention");
  async function searchProjectFiles(cwd, query) {
    if (!cwd) return { files: [] };
    try {
      const params = new URLSearchParams({ cwd, q: query || "", limit: "20" });
      const data = await apiJson(`/agent-mesh/api/files?${params.toString()}`);
      return { files: Array.isArray(data.files) ? data.files : [] };
    } catch (error) {
      return { files: [], error: describeError(error, tr("chat.searchFilesFailed")) };
    }
  }
  __name(searchProjectFiles, "searchProjectFiles");
  function buildPromptContent(attachments, promptCaps) {
    const blocks = [];
    const mentions = [];
    for (const item of attachments) {
      if (item.kind === "image") {
        if (promptCaps && promptCaps.image !== true) {
          return { error: tr("chat.imageUnsupported") };
        }
        blocks.push({ type: "image", data: item.data, mimeType: item.mimeType });
        continue;
      }
      if (item.path) {
        blocks.push({
          type: "resource_link",
          uri: toFileUri(item.path),
          name: item.name,
          ...item.mimeType ? { mimeType: item.mimeType } : {},
          ...item.size ? { size: item.size } : {}
        });
        mentions.push(formatMention(relativeMention(item.path, item.cwd || "")));
        continue;
      }
      if (item.text !== void 0 && (!promptCaps || promptCaps.embeddedContext === true)) {
        blocks.push({
          type: "resource",
          resource: {
            uri: item.uri,
            ...item.mimeType ? { mimeType: item.mimeType } : {},
            text: item.text
          }
        });
        continue;
      }
      return {
        error: tr("chat.attachUnsupported", { name: item.name })
      };
    }
    return { blocks, mentions };
  }
  __name(buildPromptContent, "buildPromptContent");
  function describeToolContent(content) {
    if (!Array.isArray(content) || content.length === 0) return null;
    const summaries = [];
    const parts = [];
    for (const item of content) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "diff") {
        const oldText = typeof item.oldText === "string" ? item.oldText : "";
        const newText = typeof item.newText === "string" ? item.newText : "";
        const delta = newText.split("\n").length - (oldText ? oldText.split("\n").length : 0);
        summaries.push(`${shortPath(item.path)} ${oldText ? tr("chat.diffLines", { sign: delta >= 0 ? "+" : "", delta }) : tr("chat.newFile")}`);
        parts.push(`--- ${item.path}
${newText.slice(0, 4e3)}`);
      } else if (item.type === "content" && item.content?.type === "text") {
        summaries.push(tr("chat.toolOutput"));
        parts.push(String(item.content.text || "").slice(0, 4e3));
      } else if (item.type === "terminal") {
        summaries.push(tr("chat.terminalLabel", { id: item.terminalId }));
      }
    }
    if (summaries.length === 0) return null;
    return { summary: summaries.join(" · "), body: parts.join("\n\n") || tr("chat.noTextContent") };
  }
  __name(describeToolContent, "describeToolContent");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-wrappers.ts
  var SYSTEM_WRAPPER_TAGS = [
    "swarm_protocol",
    "swarm_charter",
    "swarm_objective",
    "swarm_board_delta",
    "swarm_board_pointer",
    "protocol_supplement",
    "role_instructions",
    "review_contract",
    "rollover_handoff"
  ];
  function wrapperPattern() {
    return new RegExp(
      "<(" + SYSTEM_WRAPPER_TAGS.join("|") + ")(\\s[^>]*)?>([\\s\\S]*?)<\\/\\1>",
      "g"
    );
  }
  __name(wrapperPattern, "wrapperPattern");
  function splitSystemWrappers(text) {
    const source = String(text ?? "");
    const segments = [];
    const pushText = /* @__PURE__ */ __name((value) => {
      const trimmed = value.trim();
      if (trimmed) segments.push({ kind: "text", text: trimmed });
    }, "pushText");
    let last = 0;
    for (const match of source.matchAll(wrapperPattern())) {
      const index = match.index ?? 0;
      pushText(source.slice(last, index));
      const raw = match[0];
      const tag = match[1];
      segments.push({
        kind: "wrapper",
        tag,
        attrs: match[2] ?? "",
        body: match[3] ?? "",
        raw
      });
      last = index + raw.length;
    }
    pushText(source.slice(last));
    return segments;
  }
  __name(splitSystemWrappers, "splitSystemWrappers");
  var SYSTEM_WRAPPER_LABELS = {
    get swarm_protocol() {
      return tr("swarm.wrapperProtocol");
    },
    get swarm_charter() {
      return tr("swarm.wrapperCharter");
    },
    get swarm_objective() {
      return tr("swarm.wrapperObjective");
    },
    get swarm_board_delta() {
      return tr("swarm.wrapperBoardDelta");
    },
    get swarm_board_pointer() {
      return tr("swarm.wrapperBoardPointer");
    },
    get protocol_supplement() {
      return tr("swarm.wrapperProtocolSupplement");
    },
    get role_instructions() {
      return tr("swarm.wrapperRoleInstructions");
    },
    get review_contract() {
      return tr("swarm.wrapperReviewContract");
    },
    get rollover_handoff() {
      return tr("swarm.wrapperRolloverHandoff");
    }
  };
  function systemWrapperLabel(tag) {
    return SYSTEM_WRAPPER_LABELS[tag] || tag;
  }
  __name(systemWrapperLabel, "systemWrapperLabel");
  function attributeValue(attrs, name) {
    const match = new RegExp("\\b" + name + '="([^"]*)"').exec(attrs);
    return match?.[1] || "";
  }
  __name(attributeValue, "attributeValue");
  function summarizeSystemWrapper(tag, attrs, body) {
    const label = systemWrapperLabel(tag);
    const subject = attributeValue(attrs, "name") || attributeValue(attrs, "member") || attributeValue(attrs, "role");
    const range = tag === "swarm_board_delta" ? ` #${attributeValue(attrs, "from_seq")}-#${attributeValue(attrs, "to_seq")}` : "";
    const lines = body.split("\n").filter((line) => line.trim().length > 0).length;
    return tr("swarm.wrapperSummary", { label, subject: subject ? ` · ${subject}` : "", range, lines });
  }
  __name(summarizeSystemWrapper, "summarizeSystemWrapper");
  function SystemWrapperCard(props) {
    const [open, setOpen] = React.useState(false);
    const label = systemWrapperLabel(props.tag);
    return h(
      "div",
      {
        className: "am-sys-wrap",
        "data-tag": props.tag,
        "data-open": String(open),
        "data-role": "system-wrapper"
      },
      h(
        "div",
        { className: "am-sys-wrap-head" },
        h(
          "button",
          {
            type: "button",
            className: "am-sys-wrap-toggle",
            "aria-expanded": String(open),
            title: open ? tr("swarm.wrapperCollapseRaw") : tr("swarm.wrapperExpandRaw"),
            onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
          },
          h("span", { className: "am-sys-wrap-caret" }, open ? "▾" : "▸"),
          h("span", { className: "am-sys-wrap-title" }, tr("swarm.wrapperInjected", { label })),
          h(
            "span",
            { className: "am-sys-wrap-meta" },
            summarizeSystemWrapper(props.tag, props.attrs || "", props.body)
          ),
          h("span", { className: "am-sys-wrap-action" }, open ? tr("swarm.collapseRaw") : tr("swarm.expandRaw"))
        )
      ),
      open ? h("pre", { className: "am-sys-wrap-raw" }, props.raw) : null
    );
  }
  __name(SystemWrapperCard, "SystemWrapperCard");
  function renderSystemAwareMarkdown(text, markdown, streaming = false) {
    const segments = splitSystemWrappers(text);
    if (!segments.some((segment) => segment.kind === "wrapper")) {
      return text ? [h(markdown, { text, streaming })] : [];
    }
    return segments.map(
      (segment, index) => segment.kind === "wrapper" ? h(SystemWrapperCard, {
        key: `wrapper-${index}`,
        tag: segment.tag,
        attrs: segment.attrs,
        body: segment.body,
        raw: segment.raw
      }) : h(markdown, { key: `text-${index}`, text: segment.text, streaming })
    );
  }
  __name(renderSystemAwareMarkdown, "renderSystemAwareMarkdown");
  function renderSystemAwareText(text) {
    const segments = splitSystemWrappers(text);
    if (!segments.some((segment) => segment.kind === "wrapper")) return [text];
    return segments.map(
      (segment, index) => segment.kind === "wrapper" ? h(SystemWrapperCard, {
        key: `wrapper-${index}`,
        tag: segment.tag,
        attrs: segment.attrs,
        body: segment.body,
        raw: segment.raw
      }) : h("span", { key: `text-${index}`, className: "am-sys-wrap-text" }, segment.text)
    );
  }
  __name(renderSystemAwareText, "renderSystemAwareText");

  // packages/dsh-plugin-agent-mesh/ui/src/components/transcript.ts
  function PlanBlock(props) {
    const entries = props.entries || [];
    const [open, setOpen] = React.useState(true);
    if (entries.length === 0) return null;
    const done = entries.filter((entry) => entry.status === "completed").length;
    return h(
      "div",
      { className: "am-plan" },
      h(
        "button",
        { type: "button", className: "am-plan-head", onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick") },
        h("span", null, tr("chat.planProgress", { done, total: entries.length })),
        h("span", null, open ? "▾" : "▸")
      ),
      open ? entries.map(
        (entry, index) => h(
          "div",
          {
            key: index,
            className: "am-plan-item",
            "data-status": entry.status || "pending"
          },
          h(
            "span",
            null,
            entry.status === "completed" ? "✓" : entry.status === "in_progress" ? "◐" : "○"
          ),
          h("span", null, entry.content)
        )
      ) : null
    );
  }
  __name(PlanBlock, "PlanBlock");
  var PANEL_NOTICE_KINDS = /* @__PURE__ */ new Set(["swarm_receipt", "panel_notice"]);
  var LEGACY_PANEL_NOTICE_PATTERN = /^(?:已向 |已发送至 |已启动 Swarm |预检通过|预检未通过|已合并到 |合并失败)/;
  function isPanelNotice(message) {
    if (message.role !== "tool" || message.toolCallId) return false;
    if (message.kind && PANEL_NOTICE_KINDS.has(message.kind)) return true;
    return LEGACY_PANEL_NOTICE_PATTERN.test(message.text.trim());
  }
  __name(isPanelNotice, "isPanelNotice");
  function isLowLevelRecord(message) {
    if (message.role === "thought") return true;
    return message.role === "tool" && !isPanelNotice(message);
  }
  __name(isLowLevelRecord, "isLowLevelRecord");
  var FAILED_TOOL_STATUSES = /* @__PURE__ */ new Set(["failed", "error"]);
  function groupTranscriptItems(messages) {
    const items = [];
    let burst = [];
    const flush = /* @__PURE__ */ __name(() => {
      if (burst.length === 0) return;
      items.push({
        kind: "log",
        key: `log:${burst[0].id}`,
        entries: burst,
        failed: burst.filter((entry) => FAILED_TOOL_STATUSES.has(String(entry.status || ""))).length
      });
      burst = [];
    }, "flush");
    for (const message of messages) {
      if (isLowLevelRecord(message)) {
        burst.push(message);
        continue;
      }
      flush();
      items.push({ kind: "message", key: `msg:${message.id}`, message });
    }
    flush();
    return items;
  }
  __name(groupTranscriptItems, "groupTranscriptItems");
  function groupTranscriptTurns(items) {
    const turns = [];
    for (const item of items) {
      const user = item.kind === "message" && item.message.role === "user" ? item.message : null;
      let turn = turns[turns.length - 1];
      if (!turn || user) {
        turn = { key: `turn:${item.key}`, items: [] };
        turns.push(turn);
      }
      turn.items.push(item);
      if (user) turn.user = user;
    }
    return turns;
  }
  __name(groupTranscriptTurns, "groupTranscriptTurns");
  function summarizeTurn(turn) {
    const summary = { tools: 0, failed: 0, chars: 0, errored: false };
    for (const item of turn.items) {
      if (item.kind === "log") {
        for (const entry of item.entries) {
          if (entry.role !== "tool") continue;
          summary.tools += 1;
          if (FAILED_TOOL_STATUSES.has(String(entry.status || ""))) summary.failed += 1;
        }
        continue;
      }
      const message = item.message;
      if (message.role === "tool" && !isPanelNotice(message)) {
        summary.tools += 1;
        if (FAILED_TOOL_STATUSES.has(String(message.status || ""))) summary.failed += 1;
      } else if (message.role === "assistant") {
        summary.chars += message.text.length;
      } else if (message.role === "error") {
        summary.errored = true;
      }
    }
    return summary;
  }
  __name(summarizeTurn, "summarizeTurn");
  function turnHasOutcome(turn) {
    return turn.items.some(
      (item) => item.kind === "log" || item.message.role !== "user" && item.message.kind !== "swarm_receipt"
    );
  }
  __name(turnHasOutcome, "turnHasOutcome");
  function clip(value, max) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }
  __name(clip, "clip");
  function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "";
    if (ms < 1e3) return `${Math.max(1, Math.round(ms))}ms`;
    if (ms < 6e4) return `${(ms / 1e3).toFixed(1)}s`;
    const minutes = Math.floor(ms / 6e4);
    const seconds = Math.round(ms % 6e4 / 1e3);
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  __name(formatDuration, "formatDuration");
  function formatChars(count2) {
    if (count2 < 1e3) return String(count2);
    return `${(count2 / 1e3).toFixed(count2 < 1e4 ? 1 : 0)}k`;
  }
  __name(formatChars, "formatChars");
  function describeLivePhase(turn) {
    const last = turn.items[turn.items.length - 1];
    const record = last?.kind === "log" ? last.entries[last.entries.length - 1] : last?.kind === "message" ? last.message : null;
    if (!record) return tr("chat.thinking");
    if (record.role === "assistant") {
      return record.streaming ? tr("chat.streamingReply") : tr("chat.wrappingUp");
    }
    if (record.role === "tool") {
      if (record.status === "pending" || record.status === "in_progress") {
        return tr("chat.executing", { text: clip(record.text, 40) });
      }
      return tr("chat.processingResult");
    }
    if (record.role === "thought") return tr("chat.thinking");
    return tr("chat.generatingReply");
  }
  __name(describeLivePhase, "describeLivePhase");
  function turnTimerKey(turn) {
    return turn.user?.id || turn.key;
  }
  __name(turnTimerKey, "turnTimerKey");
  function StreamingAnswer(props) {
    const [, setTick] = React.useState(0);
    const streamKey = `${props.scope}\0${props.message.id}`;
    React.useEffect(() => {
      const unsubscribe = subscribeStream(streamKey, () => setTick((tick) => tick + 1));
      return () => unsubscribe();
    }, [streamKey]);
    seedStreamText(streamKey, props.message.text);
    const text = readStreamText(streamKey);
    const typing = props.active || streamBacklog(streamKey) > 0;
    React.useEffect(() => {
      props.onGrow?.();
    });
    const nodes = renderSystemAwareMarkdown(text, getMarkdown(), typing);
    return nodes.length === 1 ? nodes[0] : h(React.Fragment, null, ...nodes);
  }
  __name(StreamingAnswer, "StreamingAnswer");
  function TypingDots(props) {
    return h(
      "span",
      { className: "am-typing" },
      h(
        "span",
        { className: "am-typing-dots", "aria-hidden": "true" },
        h("span"),
        h("span"),
        h("span")
      ),
      h("span", { className: "am-typing-label" }, props.label),
      props.liveMs && props.liveMs > 0 ? h("span", { className: "am-turn-status-time" }, formatDuration(props.liveMs)) : null
    );
  }
  __name(TypingDots, "TypingDots");
  function TurnCompletion(props) {
    const failed = props.summary.errored || props.summary.failed > 0;
    const parts = [
      h("span", { className: "am-turn-done-mark", "aria-hidden": "true" }, failed ? "!" : "✓"),
      h("span", { className: "am-turn-done-title" }, failed ? tr("chat.runFailed") : tr("chat.runDone"))
    ];
    const append = /* @__PURE__ */ __name((text) => {
      parts.push(h("span", { className: "am-turn-done-sep", "aria-hidden": "true" }, "·"));
      parts.push(h("span", null, text));
    }, "append");
    if (props.durationMs && props.durationMs > 0) append(tr("chat.elapsed", { duration: formatDuration(props.durationMs) }));
    if (props.summary.tools > 0) append(tr("chat.toolCount", { count: props.summary.tools }));
    if (props.summary.failed > 0) append(tr("chat.failedCount", { count: props.summary.failed }));
    if (props.summary.chars > 0) append(tr("chat.replyChars", { chars: formatChars(props.summary.chars) }));
    return h(
      "div",
      {
        className: "am-turn-done",
        "data-state": failed ? "failed" : "done",
        role: "status"
      },
      ...parts
    );
  }
  __name(TurnCompletion, "TurnCompletion");
  function TurnRunning(props) {
    const [, setClock] = React.useState(0);
    React.useEffect(() => {
      if (props.startedAt === void 0) return void 0;
      const timer = globalThis.setInterval(() => setClock(Date.now()), 500);
      return () => globalThis.clearInterval(timer);
    }, [props.startedAt]);
    const liveMs = props.startedAt === void 0 ? 0 : Math.max(0, Date.now() - props.startedAt);
    const waitingApproval = Boolean(props.waitingApproval);
    const phase = props.phase || (waitingApproval ? tr("chat.awaitingYourApproval") : describeLivePhase(props.turn));
    if (waitingApproval) {
      return h(
        "div",
        {
          className: "am-turn-status",
          "data-waiting-approval": "true",
          role: "status",
          "aria-live": "polite"
        },
        h("span", { className: "am-turn-status-wait-dot", "aria-hidden": "true" }),
        h("span", { className: "am-turn-status-phase" }, phase),
        liveMs > 0 ? h("span", { className: "am-turn-status-time" }, formatDuration(liveMs)) : null
      );
    }
    if (!turnHasOutcome(props.turn)) {
      return h(
        "div",
        { className: "am-msg assistant", "data-typing": "true" },
        h("span", { className: "am-msg-face" }, h(AgentFace, { adapterId: props.adapterId, size: 32 })),
        h("div", { className: "am-msg-body" }, h(TypingDots, { label: phase, liveMs }))
      );
    }
    return h(
      "div",
      { className: "am-turn-status", role: "status", "aria-live": "polite" },
      h("span", { className: "am-typing-pulse", "aria-hidden": "true" }),
      h("span", { className: "am-turn-status-phase" }, phase),
      liveMs > 0 ? h("span", { className: "am-turn-status-time" }, formatDuration(liveMs)) : null
    );
  }
  __name(TurnRunning, "TurnRunning");
  function TranscriptView(props) {
    const bodyRef = React.useRef(null);
    const stickyRef = React.useRef(null);
    if (stickyRef.current === null) stickyRef.current = true;
    const pairRef = React.useRef(null);
    if (pairRef.current === null) pairRef.current = props.pair ?? "";
    const scrollQueuedRef = React.useRef(false);
    const [showJump, setShowJump] = React.useState(false);
    const nextPair = props.pair ?? "";
    const pairChanged = pairRef.current !== nextPair;
    if (pairChanged) {
      pairRef.current = nextPair;
      stickyRef.current = true;
      scrollQueuedRef.current = false;
    }
    const handleScroll = /* @__PURE__ */ __name(() => {
      const el = bodyRef.current;
      if (!el) return;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
      stickyRef.current = nearBottom;
      setShowJump((prev) => prev === !nearBottom ? prev : !nearBottom);
    }, "handleScroll");
    const stickToBottom = /* @__PURE__ */ __name(() => {
      const el = bodyRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    }, "stickToBottom");
    const requestStickToBottom = /* @__PURE__ */ __name(() => {
      if (!stickyRef.current || scrollQueuedRef.current) return;
      scrollQueuedRef.current = true;
      const paint = /* @__PURE__ */ __name(() => {
        scrollQueuedRef.current = false;
        if (stickyRef.current) stickToBottom();
      }, "paint");
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(paint);
      } else {
        paint();
      }
    }, "requestStickToBottom");
    const lastMessage = props.messages[props.messages.length - 1];
    React.useEffect(() => {
      setShowJump((prev) => prev ? false : prev);
    }, [props.pair]);
    (React.useLayoutEffect ?? React.useEffect)(() => {
      const el = bodyRef.current;
      if (!el || !stickyRef.current) return;
      el.scrollTop = el.scrollHeight;
    }, [props.pair, props.messages.length]);
    React.useEffect(() => {
      requestStickToBottom();
    }, [props.pair, props.messages.length, lastMessage?.text, props.busy]);
    React.useEffect(() => {
      const el = bodyRef.current;
      if (!el || typeof ResizeObserver === "undefined") return void 0;
      const observer = new ResizeObserver(() => {
        if (stickyRef.current) requestStickToBottom();
      });
      observer.observe(el);
      for (const child of Array.from(el.children ?? [])) {
        observer.observe(child);
      }
      return () => observer.disconnect();
    }, [props.pair, props.messages.length]);
    const group = /* @__PURE__ */ __name(() => {
      const items2 = groupTranscriptItems(props.messages);
      return { items: items2, turns: groupTranscriptTurns(items2) };
    }, "group");
    const { items, turns } = React.useMemo ? React.useMemo(group, [props.messages]) : group();
    const answers = React.useRef(null);
    const completed = answers.current ??= /* @__PURE__ */ new WeakMap();
    const answerBody = /* @__PURE__ */ __name((message) => {
      const cached = completed.get(message);
      if (cached) return cached;
      const nodes = renderSystemAwareMarkdown(message.text, getMarkdown());
      completed.set(message, nodes);
      return nodes;
    }, "answerBody");
    const lastItem = items[items.length - 1];
    const runningKey = props.busy && lastItem?.kind === "log" ? lastItem.key : "";
    const activeTurn = turns[turns.length - 1];
    const timerScope = props.pair || props.adapterId;
    const activeTurnKey = activeTurn ? turnTimerKey(activeTurn) : "";
    const observedBusyRef = React.useRef(null);
    if (pairChanged) {
      observedBusyRef.current = null;
    }
    if (props.busy && activeTurn) {
      noteTurnActive(timerScope, activeTurnKey);
    } else if (observedBusyRef.current === true && activeTurn) {
      noteTurnFinished(timerScope, activeTurnKey);
    }
    observedBusyRef.current = Boolean(props.busy);
    const startedAt = props.busy && activeTurn ? turnStartedAt(timerScope, activeTurnKey) : void 0;
    const lastTurnDuration = activeTurn ? measuredTurnDuration(timerScope, activeTurnKey) ?? (props.busy ? void 0 : props.lastTurnMs) : void 0;
    const streamScope = props.streamScope || `chat:${props.pair || props.adapterId}`;
    const renderItem = /* @__PURE__ */ __name((item) => {
      if (item.kind === "log") {
        return h(ExecutionLog, {
          key: item.key,
          entries: item.entries,
          failed: item.failed,
          running: item.key === runningKey
        });
      }
      const m = item.message;
      const streamKey = `${streamScope}\0${m.id}`;
      if (m.role === "user") {
        const hasSegments = Array.isArray(m.segments) && m.segments.length > 0;
        return h(
          "div",
          { key: item.key, className: "am-msg user" },
          ...hasSegments ? m.segments.map(
            (seg, idx) => seg.type === "agent" || seg.type === "member" ? h(
              "span",
              {
                key: `seg-${idx}`,
                className: "am-mention-pill in-msg",
                "data-kind": seg.type === "member" ? "member" : "adapter",
                "data-adapter": seg.adapterId || "",
                title: seg.type === "agent" ? tr("chat.agentSegmentTitle", { label: seg.label, meta: seg.meta ? ` (${seg.meta})` : "" }) : tr("chat.memberSegmentTitle", { member: seg.memberName || seg.label })
              },
              h(AgentLogo, { adapterId: seg.adapterId || "dsh", size: 16 }),
              h("span", null, seg.label),
              seg.meta ? h("span", { className: "am-mention-meta" }, `· ${seg.meta}`) : null
            ) : seg.text
          ) : renderSystemAwareText(m.text),
          m.attachments && m.attachments.length ? h(
            "div",
            { className: "am-attach-row" },
            ...m.attachments.map(
              (attachment, index) => h(
                "span",
                { key: index, className: "am-chip" },
                attachment.preview ? h("img", { src: attachment.preview, alt: "" }) : null,
                h("span", { className: "am-chip-name" }, attachment.name)
              )
            )
          ) : null,
          !props.busy && m.cursorId && props.onRewind ? h(
            "div",
            { className: "am-msg-actions" },
            h(
              "button",
              {
                type: "button",
                className: "am-msg-action-btn",
                title: tr("chat.rewindTitle"),
                onClick: /* @__PURE__ */ __name(() => props.onRewind?.(m), "onClick")
              },
              tr("chat.rewindHere")
            )
          ) : null
        );
      }
      if (m.role === "tool") {
        return h(getToolRow(), { key: item.key, message: m });
      }
      if (m.role === "error") {
        return h("div", { key: item.key, className: "am-msg error", role: "alert" }, m.text);
      }
      return h(
        "div",
        {
          key: item.key,
          className: "am-msg assistant",
          "data-streaming": m.streaming ? "true" : "false"
        },
        h("span", { className: "am-msg-face" }, h(AgentFace, { adapterId: m.boardSource?.adapterId ?? props.adapterId, size: 32 })),
        h(
          "div",
          { className: "am-msg-body" },
          m.boardSource ? h("div", { className: "am-dim" }, m.boardSource.label) : null,
          ...m.streaming || streamBacklog(streamKey) > 0 ? [
            h(StreamingAnswer, {
              scope: streamScope,
              message: m,
              active: Boolean(m.streaming),
              onGrow: requestStickToBottom
            })
          ] : answerBody(m)
        )
      );
    }, "renderItem");
    return h(
      "div",
      { className: "am-scroll-wrap" },
      h(
        "div",
        { ref: bodyRef, className: props.className || "am-mesh-body", onScroll: handleScroll },
        ...turns.map((turn, index) => {
          const isLast = index === turns.length - 1;
          const isActive = Boolean(props.busy) && isLast;
          const children = turn.items.map(renderItem);
          if (isActive) {
            children.push(
              h(TurnRunning, {
                key: "running",
                turn,
                adapterId: props.adapterId,
                startedAt,
                phase: props.phase,
                waitingApproval: props.waitingApproval
              })
            );
          } else if (isLast && props.idleLabel) {
            children.push(
              h(
                "div",
                { key: "idle", className: "am-turn-status", role: "status" },
                h("span", { className: "am-turn-status-phase" }, props.idleLabel),
                lastTurnDuration ? h("span", { className: "am-turn-status-time" }, formatDuration(lastTurnDuration)) : null
              )
            );
          } else if (isLast && turnHasOutcome(turn)) {
            children.push(
              h(TurnCompletion, {
                key: "done",
                summary: summarizeTurn(turn),
                durationMs: lastTurnDuration
              })
            );
          }
          return h(
            "div",
            {
              key: turn.key,
              className: "am-turn",
              "data-state": isActive ? "running" : "done"
            },
            ...children
          );
        })
      ),
      showJump ? h(
        "button",
        {
          type: "button",
          className: "am-scroll-bottom",
          onClick: /* @__PURE__ */ __name(() => {
            stickyRef.current = true;
            setShowJump(false);
            const el = bodyRef.current;
            if (!el) return;
            if (typeof el.scrollTo === "function") {
              el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
            } else {
              el.scrollTop = el.scrollHeight;
            }
          }, "onClick")
        },
        tr("chat.backToBottom")
      ) : null
    );
  }
  __name(TranscriptView, "TranscriptView");
  var ToolRowInner = /* @__PURE__ */ __name(function ToolRow(props) {
    const message = props.message;
    const [open, setOpen] = React.useState(Boolean(props.detailed));
    const detail = describeToolContent(message.content);
    const failed = message.status === "failed" || message.status === "error";
    const running = message.status === "pending" || message.status === "in_progress";
    const icon = failed ? "✕" : running ? "◐" : message.status === "completed" ? "✓" : "▸";
    return h(
      "div",
      { className: "am-tool", "data-status": message.status || "" },
      h(
        "div",
        { className: "am-tool-main" },
        h("span", null, icon),
        h("span", null, message.text),
        detail ? h(
          "button",
          {
            type: "button",
            className: "am-tool-toggle",
            title: open ? tr("chat.collapseToolResult") : tr("chat.expandToolResult", { summary: detail.summary }),
            onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
          },
          open ? tr("chat.collapseResult") : detail.summary
        ) : null
      ),
      open && detail ? h("pre", { className: "am-tool-detail" }, detail.body) : null
    );
  }, "ToolRow");
  var toolRowMemo = null;
  function getToolRow() {
    return toolRowMemo ??= memoComponent(ToolRowInner);
  }
  __name(getToolRow, "getToolRow");
  function ExecutionLog(props) {
    const [open, setOpen] = React.useState(false);
    const running = Boolean(props.running);
    const count2 = props.entries.length;
    const failed = props.failed;
    const lastEntry = props.entries[count2 - 1];
    const bodyRef = React.useRef(null);
    const stickyRef = React.useRef(null);
    if (stickyRef.current === null) stickyRef.current = true;
    const handleBodyScroll = /* @__PURE__ */ __name(() => {
      const el = bodyRef.current;
      if (!el) return;
      stickyRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
    }, "handleBodyScroll");
    React.useEffect(() => {
      const el = bodyRef.current;
      if (!el || !open || !running || !stickyRef.current) return;
      el.scrollTop = el.scrollHeight;
    }, [open, running, count2, lastEntry?.text, lastEntry?.status]);
    return h(
      "div",
      {
        className: "am-exec-log",
        "data-open": String(open),
        "data-failed": String(failed > 0)
      },
      h(
        "button",
        {
          type: "button",
          className: "am-exec-log-head",
          "aria-expanded": String(open),
          title: open ? tr("chat.collapseExecLog") : tr("chat.expandExecLog"),
          onClick: /* @__PURE__ */ __name(() => setOpen((prev) => !prev), "onClick")
        },
        h("span", { className: "am-exec-log-caret" }, open ? "▾" : "▸"),
        h("span", { className: "am-exec-log-title" }, tr("chat.execLog")),
        h("span", { className: "am-exec-log-meta" }, tr("chat.execLogCount", { count: count2 })),
        failed > 0 ? h(
          "span",
          {
            className: "am-exec-log-alert",
            role: "alert",
            title: tr("chat.execLogFailedTitle", { failed })
          },
          tr("chat.execLogFailed", { failed })
        ) : null,
        running ? h(
          "span",
          { className: "am-exec-log-running" },
          h("span", { className: "am-typing-pulse" }),
          tr("common.statusRunning")
        ) : null
      ),
      open ? h(
        "div",
        { ref: bodyRef, className: "am-exec-log-body", onScroll: handleBodyScroll },
        ...props.entries.map(
          (entry, index) => renderLogRecord(entry, index, running && index === count2 - 1)
        )
      ) : null
    );
  }
  __name(ExecutionLog, "ExecutionLog");
  function renderLogRecord(entry, index, liveTail) {
    const key = entry.id || `record-${index}`;
    if (entry.role === "thought") {
      return h(getThoughtBlock(), {
        key,
        text: entry.text,
        defaultOpen: true,
        streaming: liveTail && Boolean(entry.streaming)
      });
    }
    return h(getToolRow(), { key, message: entry, detailed: true });
  }
  __name(renderLogRecord, "renderLogRecord");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-composer.ts
  function AgentSlotPopover(props) {
    const s = useMeshStore();
    const { slot, slotLabel, suggestedName, onUpdate, onRemove, onClose } = props;
    const adapter = s.adapters.find((a) => a.id === slot.adapterId);
    const caps = extractCaps(adapter, null);
    const isProbing = s.probingIds.has(slot.adapterId);
    const headerLabel = slotLabel || slot.name || displayAdapterName(slot.adapterId, adapter?.title);
    const globalWorkspaceMode = adapter?.workspaceMode || s.settings?.defaultWorkspaceMode || "inherit";
    const workspaceModeLabel = globalWorkspaceMode === "worktree" ? tr("chat.wsIsolatedTitle") : tr("chat.wsInheritTitle");
    const globalEffortId = adapter?.defaultReasoningEffort || caps.efforts?.currentId || "";
    const globalEffortOption = (caps.efforts?.options || []).find((o) => o.id === globalEffortId);
    const globalEffortLabel = globalEffortId ? localizeOption(EFFORT_LABELS, globalEffortId, globalEffortOption?.label || globalEffortId) : "";
    const globalModelId = adapter?.defaultModelId || "";
    const rawModelLabel = (caps.models?.options || []).find((m) => m.id === globalModelId)?.label || globalModelId;
    const globalModelLabel = rawModelLabel.startsWith("[") || rawModelLabel.startsWith("{") ? "" : rawModelLabel;
    React.useEffect(() => {
      s.ensureProbed(slot.adapterId);
    }, [slot.adapterId]);
    return h(
      "div",
      { className: "am-slot-pop", role: "dialog", "aria-label": tr("swarm.slotConfigAria") },
      h(
        "div",
        { className: "am-slot-pop-head" },
        h(
          "span",
          { style: { display: "inline-flex", alignItems: "center", gap: "6px" } },
          h(AgentFace, { adapterId: slot.adapterId, size: 18 }),
          headerLabel,
          isProbing ? h("span", { className: "am-notice" }, tr("chat.loadingModels")) : null
        ),
        h(
          "button",
          { type: "button", className: "am-chip-x", title: tr("common.close"), onClick: onClose },
          "×"
        )
      ),
      h(
        "div",
        { className: "am-slot-grid" },
        h(
          "label",
          { className: "am-field" },
          tr("chat.model"),
          caps.models && caps.models.options.length > 0 ? h(
            "select",
            {
              className: "am-select",
              value: slot.model || "",
              onChange: /* @__PURE__ */ __name((e) => onUpdate({ model: e.target.value }), "onChange")
            },
            h(
              "option",
              { value: "" },
              globalModelLabel ? tr("swarm.followGlobalModelWith", { label: globalModelLabel }) : tr("swarm.followGlobalModel")
            ),
            ...renderSelectOptions(caps.models.options)
          ) : h("input", {
            className: "am-input",
            value: slot.model || "",
            placeholder: isProbing ? tr("swarm.probing") : tr("swarm.modelIdPlaceholder"),
            onChange: /* @__PURE__ */ __name((e) => onUpdate({ model: e.target.value }), "onChange")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.memberNameLabel"),
          h("input", {
            className: "am-input",
            value: slot.name || "",
            placeholder: tr("swarm.memberNameInputPlaceholder", { example: suggestedName || `${slot.adapterId}-1` }),
            onChange: /* @__PURE__ */ __name((e) => onUpdate({ name: e.target.value }), "onChange"),
            onKeyDown: /* @__PURE__ */ __name((e) => {
              if (e.key === "Enter" && !e.nativeEvent?.isComposing) {
                e.preventDefault();
                onClose();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }, "onKeyDown")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.permission"),
          h(
            "select",
            {
              className: "am-select",
              title: tr("swarm.slotPermissionTitle"),
              value: slot.permission || "workspace_full",
              onChange: /* @__PURE__ */ __name((e) => {
                const nextPermission = e.target.value;
                onUpdate(
                  nextPermission === "read_only" ? { permission: nextPermission, workspaceMode: "inherit" } : { permission: nextPermission }
                );
              }, "onChange")
            },
            h("option", { value: "workspace_full" }, tr("swarm.fullAccessReadWrite")),
            h("option", { value: "read_only" }, tr("swarm.readOnlyReview"))
          )
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.workspace"),
          h(
            "select",
            {
              className: "am-select",
              value: slot.workspaceMode || "",
              onChange: /* @__PURE__ */ __name((e) => onUpdate({ workspaceMode: e.target.value }), "onChange")
            },
            h("option", { value: "" }, tr("swarm.followGlobalWith", { label: workspaceModeLabel })),
            h("option", { value: "worktree" }, tr("swarm.isolatedRecommended")),
            h("option", { value: "inherit" }, tr("swarm.sharedCurrentDir"))
          )
        )
      ),
      caps.efforts && caps.efforts.options.length > 0 ? h(
        "div",
        { className: "am-field" },
        tr("swarm.reasoningThinkingEffort"),
        h(
          "div",
          { className: "am-effort-pills" },
          h(
            "button",
            {
              type: "button",
              className: "am-chip-toggle",
              "data-on": String(!slot.reasoningEffort),
              title: tr("swarm.effortFollowAdapterTitle"),
              onClick: /* @__PURE__ */ __name(() => onUpdate({ reasoningEffort: "" }), "onClick")
            },
            globalEffortLabel ? tr("swarm.followGlobalWith", { label: globalEffortLabel }) : tr("swarm.followGlobal")
          ),
          ...caps.efforts.options.map(
            (opt) => h(
              "button",
              {
                key: opt.id,
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(slot.reasoningEffort === opt.id),
                onClick: /* @__PURE__ */ __name(() => onUpdate({ reasoningEffort: opt.id }), "onClick")
              },
              localizeOption(EFFORT_LABELS, opt.id, opt.label)
            )
          )
        )
      ) : null,
      h(
        "div",
        { className: "am-row-hint" },
        tr("swarm.slotScopeHint")
      ),
      h(
        "div",
        { className: "am-footer-bar" },
        h(
          "button",
          { type: "button", className: "am-btn tiny danger", onClick: onRemove },
          tr("swarm.removeMember")
        ),
        h(
          "button",
          { type: "button", className: "am-btn tiny primary", onClick: onClose },
          tr("chat.runDone")
        )
      )
    );
  }
  __name(AgentSlotPopover, "AgentSlotPopover");
  function SwarmComposerBar(props) {
    const s = useMeshStore();
    const { sessionId, activeSwarm, draftState, editingSlotId, onEditSlot, onOpenDock, onAddAgent } = props;
    const [pickerOpen, setPickerOpen] = React.useState(false);
    const [pickerIndex, setPickerIndex] = React.useState(0);
    const pickerWrapRef = React.useRef(null);
    useDismissPopover(pickerOpen, setPickerOpen, pickerWrapRef);
    const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
    const slots = draftState.slots || [];
    const { labelById } = resolveSwarmSlots(slots);
    React.useEffect(() => {
      if (pickerOpen) setPickerIndex(0);
    }, [pickerOpen]);
    const onPickerKeyDown = /* @__PURE__ */ __name((event) => {
      if (!pickerOpen) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setPickerOpen(true);
          setPickerIndex(0);
        }
        return;
      }
      if (readyAdapters.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setPickerIndex((prev) => (prev + 1) % readyAdapters.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setPickerIndex((prev) => (prev - 1 + readyAdapters.length) % readyAdapters.length);
      } else if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const chosen = readyAdapters[Math.min(pickerIndex, readyAdapters.length - 1)];
        if (chosen) {
          setPickerOpen(false);
          onAddAgent(chosen);
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        setPickerOpen(false);
      }
    }, "onPickerKeyDown");
    const slotSummary = /* @__PURE__ */ __name((slot) => buildSlotMetaSummary(slot, s.adapters), "slotSummary");
    const currentMode = uiAutonomyMode(draftState.autonomyMode, "supervised");
    const nextMode = currentMode === "supervised" ? "autonomous" : "supervised";
    return h(
      "div",
      { className: "am-swarm-bar" },
      h(
        "div",
        { className: "am-slot-row" },
        ...slots.map((slot) => {
          const summary = slotSummary(slot);
          const chipLabel = labelById.get(slot.id) || slot.name || displayAdapterName(slot.adapterId);
          return h(
            "span",
            {
              key: slot.id,
              className: "am-slot-chip",
              "data-open": String(editingSlotId === slot.id)
            },
            h(
              "button",
              {
                type: "button",
                className: "am-slot-btn",
                title: tr("swarm.slotChipTitle"),
                onClick: /* @__PURE__ */ __name(() => onEditSlot(editingSlotId === slot.id ? null : slot.id), "onClick")
              },
              h(AgentLogo, { adapterId: slot.adapterId, size: 14 }),
              h("span", null, chipLabel),
              summary ? h("span", { className: "am-slot-meta" }, `· ${summary}`) : null,
              h("span", { className: "am-switch-caret" }, "▾")
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-chip-x",
                title: tr("swarm.remove"),
                onClick: /* @__PURE__ */ __name(() => {
                  if (editingSlotId === slot.id) onEditSlot(null);
                  s.removeSwarmSlot(sessionId, slot.id);
                }, "onClick")
              },
              "×"
            )
          );
        }),
        h(
          "div",
          { className: "am-switch-wrap", ref: pickerWrapRef, onKeyDown: onPickerKeyDown },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "aria-haspopup": "menu",
              "aria-expanded": String(pickerOpen),
              title: tr("swarm.addAgentTitle"),
              onClick: /* @__PURE__ */ __name(() => setPickerOpen((v) => !v), "onClick")
            },
            tr("swarm.addAgentButton")
          ),
          pickerOpen ? h(
            "div",
            { className: "am-menu", "data-open": "up", role: "menu" },
            ...readyAdapters.map(
              (adapter, idx) => h(
                "button",
                {
                  key: adapter.id,
                  type: "button",
                  role: "menuitem",
                  className: "am-menu-item",
                  "data-active": String(idx === pickerIndex),
                  onMouseEnter: /* @__PURE__ */ __name(() => setPickerIndex(idx), "onMouseEnter"),
                  onClick: /* @__PURE__ */ __name(() => {
                    setPickerOpen(false);
                    onAddAgent(adapter);
                  }, "onClick")
                },
                h(AgentFace, { adapterId: adapter.id, size: 18 }),
                h("span", { className: "am-menu-label" }, displayAdapterName(adapter.id, adapter.title))
              )
            )
          ) : null
        )
      ),
      h(
        "div",
        { className: "am-ctrl-group am-swarm-bar-right" },
        !activeSwarm ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny am-autonomy-toggle",
            "data-role": "draft-autonomy",
            "data-mode": currentMode,
            "data-on": String(currentMode === "supervised"),
            title: currentMode === "supervised" ? tr("swarm.autonomySupervisedToggleTitle") : tr("swarm.autonomyAutoToggleTitle"),
            onClick: /* @__PURE__ */ __name(() => s.setSwarmDraft(sessionId, { autonomyMode: nextMode }), "onClick")
          },
          h("span", { className: "am-autonomy-dot", "data-mode": currentMode }),
          h("span", null, AUTONOMY_SHORT_LABELS[currentMode])
        ) : h(
          React.Fragment,
          null,
          h(
            "span",
            { className: "am-dim am-swarm-bar-count", style: { fontSize: "var(--am-text-xs)" } },
            tr("swarm.swarmChipMeta", { count: (activeSwarm.members || []).length, used: activeSwarm.budget?.used ?? 0, limit: activeSwarm.budget?.limit ?? 0 })
          ),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: onOpenDock },
            tr("swarm.rightWorkGraph")
          )
        )
      )
    );
  }
  __name(SwarmComposerBar, "SwarmComposerBar");

  // packages/dsh-plugin-agent-mesh/ui/src/components/composer.ts
  function MeshComposer(props) {
    const s = useMeshStore();
    const { sessionId, adapterId, busy, cwd, promptCaps } = props;
    const [draft, setDraft] = React.useState("");
    const [attachments, setAttachments] = React.useState([]);
    const [menu, setMenu] = React.useState(null);
    const [editingSlotId, setEditingSlotId] = React.useState(null);
    const [error, setError] = React.useState("");
    const [dragging, setDragging] = React.useState(false);
    const composerRef = React.useRef(null);
    const editorRef = React.useRef(null);
    const popRef = React.useRef(null);
    const fileInputRef = React.useRef(null);
    const currentInput = React.useRef({ sessionId, adapterId, attachments });
    currentInput.current = { sessionId, adapterId, attachments };
    useDismissPopover(
      Boolean(menu),
      (next) => {
        if (!next) setMenu(null);
      },
      composerRef
    );
    const searchTimer = React.useRef(null);
    const searchSeq = React.useRef(null);
    const composingRef = React.useRef(null);
    const lastRangeRef = React.useRef(null);
    const editorSlotIdsRef = React.useRef(null);
    if (searchSeq.current === null) searchSeq.current = 0;
    if (composingRef.current === null) composingRef.current = false;
    if (editorSlotIdsRef.current === null) editorSlotIdsRef.current = /* @__PURE__ */ new Set();
    const swarmMode = Boolean(props.swarmMode);
    const activeSwarm = props.activeSwarm || null;
    const swarmDraft = props.swarmDraft || {
      active: false,
      permissionCeiling: "workspace_full",
      slots: []
    };
    const editingSlot = (swarmDraft.slots || []).find((slot) => slot.id === editingSlotId) || null;
    const canMentionAgents = Boolean(swarmMode || props.onSwarmSend);
    const showStop = Boolean(busy || props.canStop);
    const clearEditorDom = /* @__PURE__ */ __name(() => {
      const el = editorRef.current;
      if (el) el.textContent = "";
      editorSlotIdsRef.current.clear();
      lastRangeRef.current = null;
      setDraft("");
    }, "clearEditorDom");
    const saveCurrentSelection = /* @__PURE__ */ __name(() => {
      if (typeof window === "undefined") return;
      const el = editorRef.current;
      const sel = window.getSelection?.();
      if (!el || !sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.startContainer)) {
        lastRangeRef.current = range.cloneRange();
      }
    }, "saveCurrentSelection");
    const syncFromEditor = /* @__PURE__ */ __name((options = {}) => {
      const el = editorRef.current;
      if (!el) return { text: draft, segments: [], activeSlotIds: /* @__PURE__ */ new Set() };
      const serialized = serializeEditorNode(el, swarmDraft.slots || [], s.adapters);
      const hasPills = serialized.activeSlotIds.size > 0 || Boolean(el.querySelector?.(".am-mention-pill"));
      if (!serialized.text.trim() && !hasPills && el.childNodes.length > 0) {
        const onlyEmptyBreaks = Array.from(el.childNodes).every(
          (n) => n.nodeType === 1 && n.tagName === "BR" || n.nodeType === 3 && !(n.nodeValue || "").trim()
        );
        if (onlyEmptyBreaks && serialized.text.replace(/\n/g, "").length === 0) {
          el.textContent = "";
          serialized.text = "";
          serialized.segments = [];
        }
      }
      setDraft(serialized.text);
      if (options.pruneRemovedSlots !== false) {
        for (const prevId of Array.from(editorSlotIdsRef.current)) {
          if (!serialized.activeSlotIds.has(prevId)) {
            editorSlotIdsRef.current.delete(prevId);
            if (editingSlotId === prevId) setEditingSlotId(null);
            s.removeSwarmSlot(sessionId, prevId);
          }
        }
      }
      return serialized;
    }, "syncFromEditor");
    React.useEffect(() => {
      editorRef.current?.focus?.();
    }, [sessionId, adapterId]);
    React.useEffect(() => {
      if (!props.seedDraft) return;
      const text = props.seedDraft.text || "";
      const el = editorRef.current;
      if (el) {
        el.textContent = text;
        focusEditorAtEnd(el);
      }
      setDraft(text);
      setMenu(null);
    }, [props.seedDraft?.seq]);
    React.useEffect(() => {
      const seed = store.composerDrafts.get(sessionId) || "";
      if (!seed) return;
      const el = editorRef.current;
      if (el && !(el.textContent || "").trim()) {
        el.textContent = seed;
        focusEditorAtEnd(el);
      }
      setDraft((prev) => prev || seed);
    }, [sessionId]);
    React.useEffect(() => {
      const el = editorRef.current;
      store.composerDrafts.set(sessionId, el ? el.textContent || "" : draft);
    }, [draft, sessionId]);
    React.useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      const slots = swarmDraft.slots || [];
      const { labelById } = resolveSwarmSlots(slots);
      const slotById = new Map(slots.map((slot) => [slot.id, slot]));
      let mutated = false;
      const pills = el.querySelectorAll?.(".am-mention-pill[data-slot-id]") || [];
      for (const pill of pills) {
        const sid = pill.getAttribute("data-slot-id");
        if (!sid) continue;
        const slot = slotById.get(sid);
        if (!slot) {
          pill.remove();
          editorSlotIdsRef.current.delete(sid);
          mutated = true;
          continue;
        }
        const label = labelById.get(sid) || slot.name || displayAdapterName(slot.adapterId);
        const meta = buildSlotMetaSummary(slot, s.adapters);
        updateMentionPillElement(pill, {
          label,
          meta,
          open: editingSlotId === sid,
          title: tr("chat.pillTitle", { label, meta: meta ? tr("chat.pillMeta", { meta }) : "" })
        });
      }
      if (mutated || pills.length > 0) {
        syncFromEditor({ pruneRemovedSlots: false });
      }
    }, [swarmDraft.slots, editingSlotId, s.adapters]);
    React.useEffect(() => {
      const activeEl = popRef.current?.querySelector?.('[data-active="true"]');
      activeEl?.scrollIntoView?.({ block: "nearest" });
    }, [menu?.index, menu?.kind]);
    React.useEffect(
      () => () => {
        if (searchTimer.current) clearTimeout(searchTimer.current);
      },
      []
    );
    const addFiles = /* @__PURE__ */ __name(async (fileList) => {
      const next = [];
      for (const file of Array.from(fileList || [])) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          setError(tr("chat.fileTooLarge", { name: file.name }));
          continue;
        }
        if (file.type.startsWith("image/")) {
          const data = await readFileAsBase64(file);
          next.push({
            id: uid(),
            kind: "image",
            name: file.name,
            mimeType: file.type,
            size: file.size,
            data,
            preview: `data:${file.type};base64,${data}`
          });
          continue;
        }
        const filePath = hostPathFor(file);
        if (filePath) {
          next.push({
            id: uid(),
            kind: "file",
            name: file.name,
            mimeType: file.type || void 0,
            size: file.size,
            path: filePath,
            cwd
          });
          continue;
        }
        if (TEXT_LIKE.test(file.name) && file.size <= 256 * 1024) {
          next.push({
            id: uid(),
            kind: "file",
            name: file.name,
            mimeType: file.type || "text/plain",
            size: file.size,
            text: await file.text(),
            uri: `attachment://${encodeURIComponent(file.name)}`
          });
          continue;
        }
        setError(tr("chat.fileNotAttachable", { name: file.name }));
      }
      if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
    }, "addFiles");
    const buildMentionCandidates = /* @__PURE__ */ __name((query) => {
      const q = String(query || "").toLowerCase();
      const items = [];
      if (canMentionAgents) {
        if (activeSwarm) {
          if (!q || "all".startsWith(q) || ["zh", "en"].some((lang) => templateFor(lang, "chat.mentionAllAlias")?.toLowerCase().includes(q))) {
            items.push({
              entryKind: "member",
              key: "member:all",
              name: "all",
              label: "@all",
              hint: tr("chat.wakeAllMembers"),
              adapterId
            });
          }
          for (const member of sortMembersTree(activeSwarm.members || [])) {
            if (member.state === "killed") continue;
            const adapterName = displayAdapterName(member.adapterId);
            if (!q || member.name.toLowerCase().includes(q) || adapterName.toLowerCase().includes(q)) {
              items.push({
                entryKind: "member",
                key: `member:${member.name}`,
                name: member.name,
                label: `@${member.name}`,
                hint: `d${member.depth} · ${adapterName} · ${STATUS_LABELS[member.state] || member.state}`,
                adapterId: member.adapterId
              });
            }
          }
        }
        const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
        for (const adapter of readyAdapters) {
          const label = displayAdapterName(adapter.id, adapter.title);
          if (!q || adapter.id.toLowerCase().includes(q) || label.toLowerCase().includes(q)) {
            items.push({
              entryKind: "adapter",
              key: `adapter:${adapter.id}`,
              adapter,
              label: `@${label}`,
              hint: swarmMode ? tr("chat.assignAgentHint") : tr("chat.pickAgentHint")
            });
          }
        }
      }
      return items;
    }, "buildMentionCandidates");
    const openMentionMenu = /* @__PURE__ */ __name((trigger) => {
      const { query } = trigger;
      const baseItems = buildMentionCandidates(query);
      setEditingSlotId(null);
      setMenu((prev) => {
        const sameQuery = prev && prev.kind === "mention" && prev.query === query;
        const nextIndex = sameQuery && baseItems.length > 0 ? Math.min(prev.index, baseItems.length - 1) : 0;
        return {
          kind: "mention",
          query,
          rangeInfo: trigger,
          items: baseItems,
          index: nextIndex,
          loading: Boolean(cwd),
          fileError: void 0
        };
      });
      if (searchTimer.current) clearTimeout(searchTimer.current);
      if (!cwd) return;
      const seq = searchSeq.current = (searchSeq.current || 0) + 1;
      searchTimer.current = setTimeout(async () => {
        const { files, error: fileError } = await searchProjectFiles(cwd, query);
        if (searchSeq.current !== seq) return;
        const fileItems = files.map((file) => ({
          entryKind: "file",
          key: `file:${file.path}`,
          path: file.path,
          label: file.path,
          hint: tr("chat.projectFile")
        }));
        setMenu((prev) => {
          if (!prev || prev.kind !== "mention" || prev.query !== query) return prev;
          const combined = [...baseItems, ...fileItems];
          const clampedIndex = combined.length > 0 ? Math.min(prev.index || 0, combined.length - 1) : 0;
          return { ...prev, items: combined, index: clampedIndex, loading: false, fileError };
        });
      }, 35);
    }, "openMentionMenu");
    const buildCommandItems = /* @__PURE__ */ __name(() => {
      const cliCommands = props.commands || [];
      const cliNames = new Set(
        cliCommands.map(
          (entry) => String(entry.displayName || entry.name || "").replace(/^[\s$/]+/, "").toLowerCase()
        )
      );
      const builtIn = [
        {
          name: "swarm",
          displayName: "swarm",
          kind: "command",
          source: "plugin",
          description: activeSwarm ? tr("chat.sendToSwarmDesc") : tr("chat.startSwarmDesc")
        }
      ];
      if (props.supportsFork && props.hasBoundSession && !cliNames.has("fork")) {
        builtIn.push({
          name: "fork",
          displayName: "fork",
          kind: "command",
          source: "plugin",
          description: tr("chat.cmdForkDesc")
        });
      }
      if (props.hasRewindableCursor && props.hasBoundSession && !cliNames.has("rewind")) {
        builtIn.push({
          name: "rewind",
          displayName: "rewind",
          kind: "command",
          source: "plugin",
          description: tr("chat.cmdRewindDesc")
        });
      }
      if (showStop && !cliNames.has("stop")) {
        builtIn.push({
          name: "stop",
          displayName: "stop",
          kind: "command",
          source: "plugin",
          description: tr("chat.cmdStopDesc")
        });
      }
      if (props.hasBoundSession && !cliNames.has("new")) {
        builtIn.push({
          name: "new",
          displayName: "new",
          kind: "command",
          source: "plugin",
          description: tr("chat.cmdNewDesc")
        });
      }
      if (props.hasWorktree && !cliNames.has("diff")) {
        builtIn.push({
          name: "diff",
          displayName: "diff",
          kind: "command",
          source: "plugin",
          description: tr("chat.cmdDiffDesc")
        });
      }
      const builtInNames = new Set(builtIn.map((entry) => entry.name.toLowerCase()));
      return [
        ...builtIn,
        ...cliCommands.filter((entry) => !builtInNames.has(entry.name.toLowerCase()))
      ];
    }, "buildCommandItems");
    const refreshTriggerFromCaret = /* @__PURE__ */ __name(() => {
      const el = editorRef.current;
      if (!el) return;
      const trigger = getCaretTriggerInfo(el);
      if (!trigger) {
        setMenu(null);
        return;
      }
      if (trigger.kind === "mention") {
        openMentionMenu(trigger);
        return;
      }
      if (trigger.kind === "command") {
        const query = trigger.query;
        const allCommands = filterCommandsBySigil(buildCommandItems(), trigger.sigil);
        const matched = matchCommandItems(allCommands, query);
        if (matched.length > 0 || trigger.sigil === "/" && query === "") {
          setEditingSlotId(null);
          setMenu({
            kind: "command",
            sigil: trigger.sigil,
            query,
            rangeInfo: trigger,
            index: 0,
            items: matched
          });
          return;
        }
      }
      setMenu(null);
    }, "refreshTriggerFromCaret");
    const handleEditorInput = /* @__PURE__ */ __name(() => {
      saveCurrentSelection();
      syncFromEditor();
      if (!composingRef.current) {
        refreshTriggerFromCaret();
      }
    }, "handleEditorInput");
    const insertNodeIntoEditor = /* @__PURE__ */ __name((insertedNode, rangeInfo) => {
      const el = editorRef.current;
      if (!el || typeof document === "undefined" || !insertedNode) return;
      el.focus();
      const sel = window.getSelection?.();
      let range = null;
      if (rangeInfo && rangeInfo.node && el.contains(rangeInfo.node) && rangeInfo.node.nodeType === 3) {
        const maxLen = (rangeInfo.node.nodeValue || "").length;
        const start = Math.max(0, Math.min(rangeInfo.startOffset, maxLen));
        const end = Math.max(start, Math.min(rangeInfo.endOffset, maxLen));
        range = document.createRange();
        range.setStart(rangeInfo.node, start);
        range.setEnd(rangeInfo.node, end);
        range.deleteContents();
      } else if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).startContainer)) {
        range = sel.getRangeAt(0).cloneRange();
        range.deleteContents();
      } else if (lastRangeRef.current && el.contains(lastRangeRef.current.startContainer)) {
        range = lastRangeRef.current.cloneRange();
        range.deleteContents();
      } else {
        range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
      }
      const spaceNode = document.createTextNode(" ");
      range.insertNode(spaceNode);
      range.insertNode(insertedNode);
      const afterRange = document.createRange();
      afterRange.setStart(spaceNode, 1);
      afterRange.collapse(true);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
      lastRangeRef.current = afterRange.cloneRange();
    }, "insertNodeIntoEditor");
    const addAdapterMention = /* @__PURE__ */ __name((adapter, rangeInfo) => {
      const slot = s.addSwarmSlot(sessionId, adapter.id);
      const latestSlots = s.getSwarmDraft(sessionId).slots || [];
      const { labelById } = resolveSwarmSlots(latestSlots);
      const label = slot && labelById.get(slot.id) || displayAdapterName(adapter.id, adapter.title);
      if (slot) editorSlotIdsRef.current.add(slot.id);
      const pillEl = createMentionPillElement({
        kind: "adapter",
        slotId: slot?.id || "",
        adapterId: adapter.id,
        label,
        meta: "",
        open: false
      });
      if (pillEl) {
        insertNodeIntoEditor(pillEl, rangeInfo);
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        const token = `@${label}`;
        setDraft((prev) => `${prev}${prev && !/\s$/.test(prev) ? " " : ""}${token} `);
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
    }, "addAdapterMention");
    const applyMention = /* @__PURE__ */ __name((item) => {
      if (!menu || !item) return;
      const rangeInfo = menu.rangeInfo || null;
      if (item.entryKind === "adapter") {
        addAdapterMention(item.adapter, rangeInfo);
        return;
      }
      if (item.entryKind === "member") {
        const pillEl = createMentionPillElement({
          kind: "member",
          memberName: item.name,
          adapterId: item.adapterId || adapterId,
          label: `@${item.name}`
        });
        if (pillEl) {
          insertNodeIntoEditor(pillEl, rangeInfo);
          syncFromEditor({ pruneRemovedSlots: false });
        } else {
          setDraft((prev) => `${prev}@${item.name} `);
        }
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
        return;
      }
      const mention = formatMention(item.path);
      if (typeof document !== "undefined" && editorRef.current) {
        insertNodeIntoEditor(document.createTextNode(mention), rangeInfo);
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        setDraft((prev) => `${prev}${mention} `);
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
    }, "applyMention");
    const runPluginCommand = /* @__PURE__ */ __name((name) => {
      if (name === "swarm") {
        if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
        return true;
      }
      if (name === "fork" && props.onFork) {
        props.onFork();
        return true;
      }
      if (name === "rewind" && props.onRewindLatest) {
        props.onRewindLatest();
        return true;
      }
      if (name === "stop" && showStop) {
        props.onCancel();
        return true;
      }
      if (name === "new" && props.onNewSession) {
        props.onNewSession();
        return true;
      }
      if (name === "diff" && props.onShowDiff) {
        props.onShowDiff();
        return true;
      }
      return false;
    }, "runPluginCommand");
    const applyCommand = /* @__PURE__ */ __name((command, rangeInfo = null) => {
      if (!command) return;
      if (command.source === "plugin" && runPluginCommand(command.name)) {
        clearEditorDom();
        setMenu(null);
        requestAnimationFrame(() => editorRef.current?.focus?.());
        return;
      }
      const inserted = commandInsertText(command);
      const el = editorRef.current;
      if (el && rangeInfo && rangeInfo.node && el.contains(rangeInfo.node) && rangeInfo.node.nodeType === 3) {
        const maxLen = (rangeInfo.node.nodeValue || "").length;
        const start = Math.max(0, Math.min(rangeInfo.startOffset, maxLen));
        const end = Math.max(start, Math.min(rangeInfo.endOffset, maxLen));
        const range = document.createRange();
        range.setStart(rangeInfo.node, start);
        range.setEnd(rangeInfo.node, end);
        range.deleteContents();
        const textNode = document.createTextNode(inserted);
        range.insertNode(textNode);
        const afterRange = document.createRange();
        afterRange.setStart(textNode, inserted.length);
        afterRange.collapse(true);
        const sel = window.getSelection?.();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(afterRange);
        }
        lastRangeRef.current = afterRange.cloneRange();
        syncFromEditor({ pruneRemovedSlots: false });
      } else if (el) {
        el.textContent = inserted;
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = window.getSelection?.();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        syncFromEditor({ pruneRemovedSlots: false });
      } else {
        setDraft(inserted);
      }
      setMenu(null);
      requestAnimationFrame(() => editorRef.current?.focus?.());
    }, "applyCommand");
    const submitAsInterject = /* @__PURE__ */ __name(() => {
      if (!props.onInterject) return;
      const serialized = editorRef.current ? serializeEditorNode(editorRef.current, swarmDraft.slots || [], s.adapters) : { text: draft, segments: [] };
      const text = serialized.text.trim();
      if (!text && attachments.length === 0) return;
      const built = buildPromptContent(attachments, promptCaps);
      if (built.error !== void 0) {
        setError(built.error);
        return;
      }
      const prompt = [text, ...built.mentions].filter(Boolean).join(" ").trim();
      const display = attachments.map((item) => ({
        kind: item.kind,
        name: item.name,
        ...item.preview ? { preview: item.preview } : {}
      }));
      setError("");
      clearEditorDom();
      setAttachments([]);
      setMenu(null);
      props.onInterject(prompt, built.blocks, display);
    }, "submitAsInterject");
    const submit = /* @__PURE__ */ __name(async () => {
      const serialized = editorRef.current ? serializeEditorNode(editorRef.current, swarmDraft.slots || [], s.adapters) : { text: draft, segments: [] };
      const text = serialized.text.trim();
      const segments = serialized.segments;
      if (!text && attachments.length === 0) return;
      const pluginMatch = /^\/(swarm|fork|rewind|stop|new|diff)(?:\s|$)/i.exec(text);
      if (pluginMatch) {
        const cmdName = pluginMatch[1].toLowerCase();
        const rest = text.slice(pluginMatch[0].length).trim();
        if (cmdName === "swarm") {
          if (!rest) {
            if (!activeSwarm) s.setSwarmDraft(sessionId, { active: true });
            clearEditorDom();
            setMenu(null);
            return;
          }
          setError("");
          clearEditorDom();
          setAttachments([]);
          setMenu(null);
          setEditingSlotId(null);
          props.onSwarmSend?.(rest, segments);
          return;
        }
        const isPluginOwned = buildCommandItems().some(
          (entry) => entry.source === "plugin" && entry.name === cmdName
        );
        if (!rest && isPluginOwned && runPluginCommand(cmdName)) {
          clearEditorDom();
          setMenu(null);
          return;
        }
      }
      if ((swarmMode || (swarmDraft.slots || []).length > 0) && props.onSwarmSend) {
        setError("");
        clearEditorDom();
        setAttachments([]);
        setMenu(null);
        setEditingSlotId(null);
        props.onSwarmSend(text, segments);
        return;
      }
      if (!busy && !s.transcriptReady(sessionId, adapterId)) {
        const editor = editorRef.current;
        const previous = editor?.textContent;
        const ready = await s.restoreBeforeSend(sessionId, adapterId);
        const current = currentInput.current;
        if (current.sessionId !== sessionId || current.adapterId !== adapterId || current.attachments !== attachments || editorRef.current !== editor || editor?.textContent !== previous || s.busyPairs.has(`${sessionId}:${adapterId}`)) return;
        if (!ready) {
          setError(tr("chat.historyRestoreFailed"));
          return;
        }
      }
      const built = buildPromptContent(attachments, promptCaps);
      if (built.error !== void 0) {
        setError(built.error);
        return;
      }
      const prompt = [text, ...built.mentions].filter(Boolean).join(" ").trim();
      const display = attachments.map((item) => ({
        kind: item.kind,
        name: item.name,
        ...item.preview ? { preview: item.preview } : {}
      }));
      setError("");
      clearEditorDom();
      setAttachments([]);
      setMenu(null);
      if (busy) {
        props.onQueue({ id: uid(), text: prompt, content: built.blocks, attachments: display });
        return;
      }
      props.onSend(prompt, built.blocks, display);
    }, "submit");
    const onKeyDown = /* @__PURE__ */ __name((event) => {
      const isComposing = Boolean(event.nativeEvent?.isComposing || composingRef.current);
      if (menu && menu.items.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setMenu(
            (prev) => prev && prev.items.length > 0 ? { ...prev, index: (prev.index + 1) % prev.items.length } : prev
          );
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setMenu(
            (prev) => prev && prev.items.length > 0 ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length } : prev
          );
          return;
        }
        if ((event.key === "Enter" || event.key === "Tab") && !isComposing) {
          event.preventDefault();
          const item = menu.items[Math.min(menu.index, menu.items.length - 1)];
          if (menu.kind === "mention") applyMention(item);
          else applyCommand(item, menu.rangeInfo || null);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          setMenu(null);
          return;
        }
      }
      if (event.key === "Enter" && !isComposing) {
        if (!swarmMode && busy && (event.ctrlKey || event.metaKey) && props.onInterject) {
          event.preventDefault();
          submitAsInterject();
          return;
        }
        if (!event.shiftKey) {
          event.preventDefault();
          if (!swarmMode && busy && props.supportsNativeSteering && props.onInterject) {
            submitAsInterject();
          } else {
            submit();
          }
        }
      }
    }, "onKeyDown");
    const onKeyUp = /* @__PURE__ */ __name((event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Tab" || event.key === "Escape") {
        return;
      }
      saveCurrentSelection();
      if (!composingRef.current) {
        refreshTriggerFromCaret();
      }
    }, "onKeyUp");
    const onEditorClick = /* @__PURE__ */ __name((event) => {
      const pill = event.target?.closest?.(".am-mention-pill[data-slot-id]");
      if (pill) {
        event.preventDefault();
        event.stopPropagation();
        const sid = pill.getAttribute("data-slot-id");
        if (sid) {
          setMenu(null);
          setEditingSlotId((prev) => prev === sid ? null : sid);
        }
        return;
      }
      saveCurrentSelection();
      refreshTriggerFromCaret();
    }, "onEditorClick");
    const onEditorPaste = /* @__PURE__ */ __name((event) => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length > 0) {
        event.preventDefault();
        void addFiles(files);
        return;
      }
      const plain = event.clipboardData?.getData?.("text/plain");
      if (typeof plain === "string") {
        event.preventDefault();
        if (typeof document !== "undefined" && editorRef.current) {
          const sel = window.getSelection?.();
          if (sel && sel.rangeCount > 0 && editorRef.current.contains(sel.getRangeAt(0).startContainer)) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            const textNode = document.createTextNode(plain);
            range.insertNode(textNode);
            range.setStartAfter(textNode);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            handleEditorInput();
          }
        }
      }
    }, "onEditorPaste");
    const renderMenu = /* @__PURE__ */ __name(() => {
      if (!menu) return null;
      if (menu.kind === "command") {
        return h(
          "div",
          { className: "am-pop", ref: popRef, role: "listbox", "aria-label": tr("chat.commandsAria") },
          skillCatalogStatusNode(adapterId, cwd),
          menu.items.length === 0 ? h("div", { className: "am-pop-empty" }, tr("chat.noCommands")) : menu.items.map((item, index) => {
            const argHint = item.inputHint || item.input?.hint || "";
            const desc = item.description || "";
            const label = commandLabel(item);
            const scope = item.originScope ? SKILL_SCOPE_LABELS[item.originScope] : "";
            const confidence = item.confidence ? SKILL_CONFIDENCE_LABELS[item.confidence] : "";
            const detail = [scope, desc].filter(Boolean).join(" · ");
            const rawDiff = item.rawName && item.rawName !== label ? tr("chat.insertCommand", { name: item.rawName }) : "";
            return h(
              "button",
              {
                key: item.name,
                type: "button",
                role: "option",
                className: "am-pop-item",
                title: [label, [confidence, scope].filter(Boolean).join(" · "), rawDiff, desc].filter(Boolean).join("\n"),
                "data-active": String(index === menu.index),
                "aria-selected": String(index === menu.index),
                onMouseDown: /* @__PURE__ */ __name((e) => e.preventDefault(), "onMouseDown"),
                onMouseEnter: /* @__PURE__ */ __name(() => setMenu((prev) => prev ? { ...prev, index } : prev), "onMouseEnter"),
                onClick: /* @__PURE__ */ __name(() => applyCommand(item, menu.rangeInfo || null), "onClick")
              },
              h("span", { className: "am-pop-cmd-name" }, label),
              argHint ? h("span", { className: "am-pop-cmd-arg" }, argHint) : null,
              detail ? h("span", { className: "am-pop-cmd-hint" }, detail) : null
            );
          })
        );
      }
      const sectionLabel = {
        member: tr("chat.menuMembers"),
        adapter: swarmMode ? tr("chat.menuAgentsMulti") : tr("chat.menuAgentsSwarm"),
        file: tr("chat.projectFile")
      };
      let lastKind = "";
      const rows = [];
      menu.items.forEach((item, index) => {
        if (item.entryKind !== lastKind) {
          lastKind = item.entryKind;
          if (canMentionAgents) {
            rows.push(
              h("div", { key: `sec-${lastKind}`, className: "am-pop-section" }, sectionLabel[lastKind] || "")
            );
          }
        }
        rows.push(
          h(
            "button",
            {
              key: item.key,
              type: "button",
              role: "option",
              className: "am-pop-item",
              "data-active": String(index === menu.index),
              "aria-selected": String(index === menu.index),
              onMouseDown: /* @__PURE__ */ __name((e) => e.preventDefault(), "onMouseDown"),
              onMouseEnter: /* @__PURE__ */ __name(() => setMenu((prev) => prev ? { ...prev, index } : prev), "onMouseEnter"),
              onClick: /* @__PURE__ */ __name(() => applyMention(item), "onClick")
            },
            item.entryKind === "adapter" ? h(AgentFace, { adapterId: item.adapter.id, size: 18 }) : item.entryKind === "member" ? h(AgentFace, { adapterId: item.adapterId, size: 18 }) : null,
            h("span", { className: "am-pop-mention-label" }, item.label),
            item.hint ? h("span", { className: "am-menu-hint" }, item.hint) : null
          )
        );
      });
      if (menu.loading) {
        rows.push(h("div", { key: "loading", className: "am-pop-empty" }, tr("chat.searchProjectFiles")));
      } else if (menu.fileError) {
        rows.push(h("div", { key: "file-error", className: "am-pop-empty" }, menu.fileError));
      } else if (rows.length === 0) {
        rows.push(
          h(
            "div",
            { key: "empty", className: "am-pop-empty" },
            cwd ? tr("chat.noMenuMatches") : tr("chat.noWorkDir")
          )
        );
      }
      return h("div", { className: "am-pop", ref: popRef, role: "listbox", "aria-label": tr("chat.menuAria") }, ...rows);
    }, "renderMenu");
    const placeholderText = swarmMode ? activeSwarm ? tr("chat.swarmComposerPlaceholder") : tr("chat.swarmStartPlaceholder") : busy ? props.supportsNativeSteering ? tr("chat.busyNativeSteerPlaceholder") : tr("chat.busyQueuePlaceholder") : tr("chat.composerPlaceholder", { agent: displayAdapterName(adapterId, props.adapterTitle) });
    return h(
      React.Fragment,
      null,
      h(
        "div",
        {
          ref: composerRef,
          className: `am-composer${dragging ? " am-drop" : ""}`,
          onDragOver: /* @__PURE__ */ __name((event) => {
            event.preventDefault();
            setDragging(true);
          }, "onDragOver"),
          onDragLeave: /* @__PURE__ */ __name(() => setDragging(false), "onDragLeave"),
          onDrop: /* @__PURE__ */ __name((event) => {
            event.preventDefault();
            setDragging(false);
            void addFiles(event.dataTransfer?.files);
          }, "onDrop")
        },
        menu ? renderMenu() : null,
        editingSlot ? (() => {
          const resolvedDraft = resolveSwarmSlots(swarmDraft.slots || []);
          const slotIndex = (swarmDraft.slots || []).findIndex((item) => item.id === editingSlot.id);
          const suggestedName = slotIndex >= 0 && resolvedDraft.slotsPayload[slotIndex]?.name || `${editingSlot.adapterId}-1`;
          return h(AgentSlotPopover, {
            slot: editingSlot,
            slotLabel: resolvedDraft.labelById.get(editingSlot.id) || "",
            suggestedName,
            onUpdate: /* @__PURE__ */ __name((patch) => s.updateSwarmSlot(sessionId, editingSlot.id, patch), "onUpdate"),
            onRemove: /* @__PURE__ */ __name(() => {
              setEditingSlotId(null);
              s.removeSwarmSlot(sessionId, editingSlot.id);
            }, "onRemove"),
            onClose: /* @__PURE__ */ __name(() => setEditingSlotId(null), "onClose")
          });
        })() : null,
        swarmMode ? h(SwarmComposerBar, {
          sessionId,
          activeSwarm,
          draftState: swarmDraft,
          editingSlotId,
          onEditSlot: /* @__PURE__ */ __name((nextId) => {
            if (nextId) setMenu(null);
            setEditingSlotId(nextId);
          }, "onEditSlot"),
          onOpenDock: props.onOpenSwarmDock,
          onAddAgent: /* @__PURE__ */ __name((adapter) => addAdapterMention(adapter, null), "onAddAgent"),
          onExitSwarm: props.onExitSwarm
        }) : null,
        attachments.length > 0 ? h(
          "div",
          { className: "am-attach-row" },
          ...attachments.map(
            (item) => h(
              "span",
              { key: item.id, className: "am-chip", title: item.path || item.name },
              item.preview ? h("img", { src: item.preview, alt: "" }) : null,
              h("span", { className: "am-chip-name" }, item.name),
              h(
                "button",
                {
                  type: "button",
                  className: "am-chip-x",
                  title: tr("swarm.remove"),
                  onClick: /* @__PURE__ */ __name(() => setAttachments((prev) => prev.filter((entry) => entry.id !== item.id)), "onClick")
                },
                "×"
              )
            )
          )
        ) : null,
        props.queue.length > 0 ? h(
          "div",
          { className: "am-queue" },
          ...props.queue.map(
            (item) => h(
              "div",
              { key: item.id, className: "am-queue-row" },
              h("span", null, tr("settings.phaseQueued")),
              h("span", { className: "am-queue-text", title: item.text }, item.text || tr("chat.attachmentOnly")),
              h(
                "button",
                { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => props.onSteer(item.id), "onClick") },
                tr("chat.steerNow")
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny danger",
                  onClick: /* @__PURE__ */ __name(() => props.onDequeue(item.id), "onClick")
                },
                tr("swarm.remove")
              )
            )
          )
        ) : null,
        h("div", {
          ref: editorRef,
          className: "am-textarea am-editor",
          contentEditable: true,
          suppressContentEditableWarning: true,
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": placeholderText,
          "data-placeholder": placeholderText,
          "data-empty": String(!draft),
          onInput: handleEditorInput,
          onKeyDown,
          onKeyUp,
          onClick: onEditorClick,
          onMouseUp: saveCurrentSelection,
          onBlur: saveCurrentSelection,
          onCompositionStart: /* @__PURE__ */ __name(() => {
            composingRef.current = true;
          }, "onCompositionStart"),
          onCompositionEnd: /* @__PURE__ */ __name(() => {
            composingRef.current = false;
            handleEditorInput();
          }, "onCompositionEnd"),
          onPaste: onEditorPaste
        }),
        error ? h("div", { className: "am-error-inline" }, error) : null,
        h(
          "div",
          { className: "am-bar" },
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-tool-btn icon-only",
                title: tr("chat.attachTitle"),
                onClick: /* @__PURE__ */ __name(() => fileInputRef.current?.click(), "onClick")
              },
              tr("chat.attachButton")
            ),
            h("input", {
              ref: fileInputRef,
              type: "file",
              multiple: true,
              style: { display: "none" },
              onChange: /* @__PURE__ */ __name((event) => {
                void addFiles(event.target.files);
                event.target.value = "";
              }, "onChange")
            }),
            props.controls || null
          ),
          (() => {
            const hasDraft = Boolean(draft.trim() || attachments.length > 0);
            const isSending = Boolean(props.sending);
            const isStopping = Boolean(props.stopping);
            return h(
              "div",
              { className: "am-ctrl-group" },
              !swarmMode && busy && hasDraft && props.onInterject ? h(
                "button",
                {
                  type: "button",
                  className: "am-interject-btn",
                  title: props.supportsNativeSteering ? tr("chat.nativeSteerTitle") : tr("chat.steerTitle"),
                  disabled: isStopping,
                  onClick: submitAsInterject
                },
                tr("chat.steer")
              ) : null,
              isSending ? h(
                "button",
                {
                  type: "button",
                  className: "am-send-circle",
                  "data-action": "sending",
                  "data-sending": "true",
                  "aria-label": tr("chat.sending"),
                  "aria-busy": "true",
                  title: tr("chat.sending"),
                  disabled: true
                },
                h(SendSpinnerIcon)
              ) : showStop ? h(
                React.Fragment,
                null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "am-send-circle",
                    "data-action": "stop",
                    ...isStopping ? { "data-sending": "true", "aria-busy": "true" } : {},
                    "aria-label": isStopping ? tr("chat.interrupting") : tr("chat.stop"),
                    title: isStopping ? tr("chat.interrupting") : tr("chat.stopTurn"),
                    disabled: isStopping,
                    onClick: /* @__PURE__ */ __name(() => props.onCancel(), "onClick")
                  },
                  isStopping ? h(SendSpinnerIcon) : h(StopIcon)
                ),
                swarmMode && hasDraft ? h(
                  "button",
                  {
                    type: "button",
                    className: "am-send-circle",
                    "data-action": "send",
                    "aria-label": tr("common.send"),
                    title: tr("chat.sendSwarmInstruction"),
                    onClick: submit
                  },
                  h(SendIcon)
                ) : null
              ) : h(
                "button",
                {
                  type: "button",
                  className: "am-send-circle",
                  "data-action": "send",
                  "aria-label": tr("common.send"),
                  title: tr("common.send"),
                  disabled: !hasDraft,
                  onClick: submit
                },
                h(SendIcon)
              )
            );
          })()
        )
      ),
      h("div", { className: "am-status-row" }, props.meter || null, h(ToastStack))
    );
  }
  __name(MeshComposer, "MeshComposer");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-archive.ts
  var STATUS = {
    get closed() {
      return tr("swarm.archiveClosed");
    },
    get sleeping() {
      return tr("swarm.archiveSleeping");
    },
    get interrupted() {
      return tr("swarm.interruptedPill");
    }
  };
  var PAGE_SIZE = 10;
  var ROOT = "/agent-mesh/api/swarms";
  var textStyle = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
  var timestamp = /* @__PURE__ */ __name((value) => value ? new Date(value).toLocaleString() : "", "timestamp");
  function button(label, onClick, disabled = false) {
    return h("button", { type: "button", className: "am-btn tiny", disabled, onClick }, label);
  }
  __name(button, "button");
  function usePage(url) {
    const [page, setPage] = React.useState(null);
    const [attempt, retry] = React.useState(0);
    React.useEffect(() => {
      if (!url) return;
      const controller = new AbortController();
      const { signal } = controller;
      void apiJson(url, { signal }).then(
        (value) => {
          if (!signal.aborted) setPage({ url, value });
        },
        (error) => {
          if (!signal.aborted) setPage({ url, error: describeError(error, tr("swarm.historyLoadFailedShort")) });
        }
      );
      return () => controller.abort();
    }, [url, attempt]);
    const current = page?.url === url ? page : null;
    const notice = current?.error ? h("div", { role: "alert" }, current.error, button(tr("common.retry"), () => retry(attempt + 1))) : h("div", { role: "status", className: "am-dim" }, tr("swarm.loadingHistoryShort"));
    return { data: current?.value, notice };
  }
  __name(usePage, "usePage");
  function SwarmArchive(props) {
    const [projectId, setProject] = React.useState(props.projectId);
    const [draft, setDraft] = React.useState("");
    const [query, setQuery] = React.useState("");
    const [offset, setOffset] = React.useState(0);
    const [selected, select] = React.useState("");
    const params = new URLSearchParams({ offset: String(offset), limit: String(PAGE_SIZE) });
    if (projectId) params.set("projectId", projectId);
    if (query) params.set("q", query);
    const { data, notice } = usePage(`${ROOT}/history?${params}`);
    const switchProject = /* @__PURE__ */ __name((id) => {
      setProject(id);
      setOffset(0);
    }, "switchProject");
    if (selected) {
      return h(ArchiveDetail, { ...props, key: selected, swarmId: selected, onBack: /* @__PURE__ */ __name(() => select(""), "onBack") });
    }
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "am-dock-head" },
        h("strong", null, tr("swarm.swarmHistory")),
        button(tr("swarm.backToWorkbench"), props.onBack)
      ),
      h(
        "form",
        { className: "am-ctrl-group", onSubmit: /* @__PURE__ */ __name((event) => {
          event.preventDefault();
          setOffset(0);
          setQuery(draft.trim());
        }, "onSubmit") },
        h("input", {
          className: "am-input",
          type: "search",
          value: draft,
          placeholder: tr("swarm.searchHistoryPlaceholder"),
          "aria-label": tr("swarm.searchHistoryAria"),
          onChange: /* @__PURE__ */ __name((event) => setDraft(event.target.value), "onChange")
        }),
        h("button", { type: "submit", className: "am-btn tiny" }, tr("swarm.search")),
        projectId ? button(tr("swarm.allProjects"), () => switchProject("")) : null,
        props.projectId && projectId !== props.projectId ? button(tr("swarm.currentProject"), () => switchProject(props.projectId)) : null
      ),
      h("div", { className: "am-row-hint", title: projectId }, projectId || tr("swarm.allProjects")),
      !data ? notice : h(
        "div",
        { className: "am-dock-body", key: params.toString() },
        h(
          "div",
          { className: "am-ctrl-group" },
          button(tr("swarm.prevPage"), () => setOffset(offset - PAGE_SIZE), !offset),
          tr("swarm.pageInfo", { page: 1 + offset / PAGE_SIZE, total: data.total }),
          button(tr("swarm.nextPage"), () => setOffset(offset + PAGE_SIZE), offset + PAGE_SIZE >= data.total)
        ),
        !data.items.length ? h("div", { className: "am-dim" }, tr("swarm.noMatchingHistory")) : null,
        ...data.items.map((item) => h(
          "div",
          { key: item.swarmId, className: "am-row" },
          h(
            "div",
            { className: "am-row-text", title: item.swarmId },
            h("div", { className: "am-row-title" }, shorten(item.title || item.goal || item.swarmId, 60)),
            h("div", { className: "am-dim" }, tr("swarm.archiveRowMeta", { status: STATUS[item.displayStatus], members: item.memberCount, seq: item.boardHeadSeq, time: timestamp(item.updatedAt) })),
            !projectId ? h("button", {
              type: "button",
              className: "am-btn tiny",
              title: item.projectId,
              style: { maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" },
              onClick: /* @__PURE__ */ __name(() => switchProject(item.projectId), "onClick")
            }, tr("swarm.filterProject", { project: item.projectId })) : null
          ),
          button(tr("swarm.viewRecord"), () => select(item.swarmId))
        ))
      )
    );
  }
  __name(SwarmArchive, "SwarmArchive");
  function ArchiveDetail(props) {
    const [pages, setPages] = React.useState([]);
    const [name, setName] = React.useState("");
    const [version2, setVersion] = React.useState(0);
    const base = `${ROOT}/${encodeURIComponent(props.swarmId)}/history`;
    const before = pages.at(-1);
    const { data, notice } = usePage(`${base}?limit=30${before ? `&beforeSeq=${before}` : ""}`);
    const header = h(
      "div",
      { className: "am-dock-head" },
      button(tr("swarm.backToHistoryList"), props.onBack, Boolean(props.pending)),
      h("span", { className: "am-dim" }, tr("swarm.archiveReadOnly")),
      data && (data.displayStatus === "sleeping" || data.displayStatus === "interrupted") ? h("button", {
        type: "button",
        className: "am-btn tiny primary",
        "data-action": "resume-history",
        disabled: Boolean(props.pending),
        title: tr("swarm.archiveRestoreTitle"),
        onClick: /* @__PURE__ */ __name(() => props.onResume(props.swarmId), "onClick")
      }, props.pending || tr("swarm.restoreToGraph")) : null
    );
    if (!data) return h(React.Fragment, null, header, notice);
    const { swarm: swarm3, members } = data.snapshot;
    const member = members.find((m) => m.name === name);
    const versions = new Set((member?.sessionHistory || []).map((item) => item.version));
    if (member?.activeVersion) versions.add(member.activeVersion);
    if (!versions.size) versions.add(1);
    const choices = [...versions].sort((a, b) => b - a);
    const selected = version2 || member?.activeVersion || choices[0] || 1;
    const oldest = Math.min(...data.messages.map((post) => post.seq));
    return h(
      React.Fragment,
      null,
      header,
      h(
        "div",
        { className: "am-row-title", title: swarm3.projectId },
        STATUS[data.displayStatus],
        " · ",
        shorten(swarm3.title || swarm3.goal || swarm3.id, 50)
      ),
      h(
        "div",
        { className: "am-ctrl-group" },
        h(
          "select",
          {
            className: "am-select",
            "aria-label": tr("swarm.archiveTabsAria"),
            value: name,
            onChange: /* @__PURE__ */ __name((event) => {
              setName(event.target.value);
              setVersion(0);
            }, "onChange")
          },
          h("option", { value: "" }, tr("swarm.archiveBoardTab", { count: members.length })),
          ...members.map((m) => h("option", { key: m.name, value: m.name }, tr("swarm.archiveMemberTab", { name: m.name, adapter: m.adapterId })))
        ),
        member ? h(
          "select",
          {
            className: "am-select",
            "aria-label": tr("swarm.conversationVersionsAria"),
            value: selected,
            onChange: /* @__PURE__ */ __name((event) => setVersion(Number(event.target.value)), "onChange")
          },
          ...choices.map((v) => h("option", { key: v, value: v }, `v${v}`))
        ) : null
      ),
      member ? h(ArchiveTranscript, { key: `${name}:${selected}`, base, name, version: selected }) : h(
        "div",
        { className: "am-dock-body", key: before || "latest" },
        swarm3.goal ? h("div", { style: textStyle }, tr("swarm.goalLine", { goal: swarm3.goal })) : null,
        swarm3.objective?.focus ? h("div", { style: textStyle }, tr("swarm.currentFocusLine", { focus: swarm3.objective.focus })) : null,
        swarm3.objective?.result ? h("div", { style: textStyle }, tr("swarm.resultLine", { result: swarm3.objective.result })) : null,
        h(
          "details",
          null,
          h("summary", null, tr("swarm.memberProgress", { count: members.length })),
          ...members.map((m) => h(
            "div",
            { key: m.name, style: textStyle },
            `@${m.name} · ${STATUS_LABELS[m.state] || m.state} · ${m.lastSummary || m.scopeSummary || tr("swarm.noProgressSummary")}`
          ))
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          button(tr("swarm.olderPosts"), () => setPages([...pages, oldest]), !data.hasMore || !Number.isFinite(oldest)),
          button(tr("swarm.newerPosts"), () => setPages(pages.slice(0, -1)), !pages.length)
        ),
        !data.messages.length ? h("div", { className: "am-dim" }, tr("swarm.noPosts")) : null,
        ...data.messages.map((post) => h(
          "div",
          { key: post.seq },
          h("div", { className: "am-dim" }, `#${post.seq} · ${post.sender || tr("swarm.actorUser")} · ${POST_KIND_LABELS[post.kind] || post.kind} · ${timestamp(post.createdAt)}`),
          h("div", { style: textStyle }, post.body)
        ))
      )
    );
  }
  __name(ArchiveDetail, "ArchiveDetail");
  function ArchiveTranscript({ base, name, version: version2 }) {
    const [pages, setPages] = React.useState([]);
    const params = new URLSearchParams({ member: name, version: String(version2), limit: "30" });
    const before = pages.at(-1);
    if (before) params.set("before", before);
    const { data, notice } = usePage(`${base}/transcript?${params}`);
    if (!data) return notice;
    const next = data.nextBefore;
    return h(
      "div",
      { className: "am-dock-body", key: before || "latest" },
      data.partial ? h("div", { className: "am-notice-row", "data-severity": "warning" }, tr("swarm.archiveIncomplete")) : null,
      h(
        "div",
        { className: "am-ctrl-group" },
        button(tr("swarm.olderConversation"), () => {
          if (next) setPages([...pages, next]);
        }, !next),
        button(tr("swarm.newerConversation"), () => setPages(pages.slice(0, -1)), !pages.length)
      ),
      !data.items.length ? h("div", { className: "am-dim" }, tr("swarm.versionNoSavedConversation")) : null,
      ...data.items.map((item, i) => h(
        "div",
        { key: i },
        h("div", { className: "am-dim" }, `${item.role} · ${timestamp(item.timestamp)}`),
        h("div", { style: textStyle }, item.text)
      ))
    );
  }
  __name(ArchiveTranscript, "ArchiveTranscript");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-history.ts
  function buildHistoryFeed(events, sessionId) {
    const feed = [];
    let seq = 0;
    const nextId = /* @__PURE__ */ __name(() => `history-${sessionId}-${++seq}`, "nextId");
    const appendText = /* @__PURE__ */ __name((role, text) => {
      const last = feed[feed.length - 1];
      if (last && last.role === role) {
        feed[feed.length - 1] = { ...last, text: last.text + text };
        return;
      }
      feed.push({ id: nextId(), role, text });
    }, "appendText");
    for (const event of events) {
      switch (event.type) {
        case "thought_delta":
          appendText("thought", event.text);
          break;
        case "text_delta":
          appendText("assistant", event.text);
          break;
        case "tool_call":
        case "tool_update":
        case "permission_requested":
        case "permission_decided": {
          const next = applyToolTurnEvent(feed, event, { createId: nextId });
          if (next) {
            feed.length = 0;
            feed.push(...next);
          }
          break;
        }
        default:
          break;
      }
    }
    return feed;
  }
  __name(buildHistoryFeed, "buildHistoryFeed");
  function shortCommit(commit) {
    return commit ? commit.slice(0, 12) : tr("swarm.commitNotCaptured");
  }
  __name(shortCommit, "shortCommit");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-activity-tab.ts
  function SwarmActivityTab(props) {
    const {
      orderedMembers,
      inspectedMember,
      inspectedFeed,
      inspectedPlan,
      postText,
      setPostText,
      pending,
      selectedVersion,
      versionView,
      versionFeed,
      onSelectVersion,
      sendPost,
      inspectMember,
      openMemberDiff,
      diffState
    } = props;
    const versions = inspectedMember?.sessionHistory ?? [];
    const activeVersion = inspectedMember?.activeVersion ?? 1;
    const viewedVersion = versions.some((entry) => entry.version === selectedVersion) ? selectedVersion : activeVersion;
    const history = versionView;
    return h(
      "div",
      { className: "am-dock-body" },
      h(
        "div",
        { className: "am-member-strip" },
        ...orderedMembers.map(
          (member) => h(
            "button",
            {
              key: member.name,
              type: "button",
              className: "am-member-pill",
              "data-active": String(inspectedMember?.name === member.name),
              onClick: /* @__PURE__ */ __name(() => inspectMember(member.name, "activity"), "onClick")
            },
            h(AgentFace, { adapterId: member.adapterId, size: 14 }),
            h("span", null, `@${member.name}`),
            member.depth >= 2 ? h("span", { className: "am-tag" }, tr("swarm.subAgentTag")) : null,
            h(StatusPill, { status: member.state, dotOnly: true })
          )
        )
      ),
      inspectedMember ? h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "am-tree-row", style: { flex: "none" } },
          h(
            "div",
            { className: "am-head-row" },
            h(
              "div",
              { className: "am-row-title" },
              h(AgentFace, { adapterId: inspectedMember.adapterId, size: 18 }),
              `@${inspectedMember.name}`,
              h("span", { className: "am-tag" }, depthLabel(inspectedMember.depth)),
              h(StatusPill, { status: inspectedMember.state }),
              history ? h("span", { className: "am-tag" }, tr("swarm.readOnlyVersion", { version: history.version })) : null
            ),
            h(
              "div",
              { className: "am-ctrl-group", style: { flexWrap: "nowrap" } },
              versions.length > 0 ? h(
                "select",
                {
                  className: "am-select am-version-select",
                  style: { maxWidth: "150px" },
                  title: tr("swarm.versionSwitchTitle"),
                  value: String(viewedVersion),
                  onChange: /* @__PURE__ */ __name((e) => onSelectVersion(inspectedMember.name, Number(e.target.value)), "onChange")
                },
                ...versions.map(
                  (entry) => h(
                    "option",
                    { key: entry.version, value: String(entry.version) },
                    `v${entry.version}${entry.version === activeVersion ? tr("swarm.versionCurrentSuffix") : tr("swarm.versionReadOnlySuffix")}`
                  )
                )
              ) : null,
              !history && inspectedMember.branch && inspectedMember.sessionId ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  onClick: /* @__PURE__ */ __name(() => openMemberDiff(inspectedMember), "onClick")
                },
                "Diff"
              ) : null
            )
          ),
          h(
            "div",
            { className: "am-row-hint" },
            [
              displayAdapterName(inspectedMember.adapterId),
              inspectedMember.model || null,
              inspectedMember.reasoningEffort ? tr("swarm.effortChip", { effort: localizeOption(EFFORT_LABELS, inspectedMember.reasoningEffort, inspectedMember.reasoningEffort) }) : null,
              inspectedMember.spawnedBy ? tr("swarm.dispatchedBy", { member: inspectedMember.spawnedBy }) : null,
              inspectedMember.branch ? tr("swarm.worktreeChip", { branch: inspectedMember.branch }) : null
            ].filter(Boolean).join(" · ")
          )
        ),
        history ? h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "am-history-banner", style: { padding: "6px 8px" } },
            tr("swarm.readOnlyReplay", { version: history.version, commit: shortCommit(history.worktreeCommit) }),
            history.reason ? tr("swarm.replayReason", { reason: history.reason }) : "",
            ` · ${history.createdAt}`
          ),
          history.loading ? h("div", { className: "am-empty-card" }, tr("swarm.loadingHistory")) : history.error ? h("div", { className: "am-empty-card" }, tr("swarm.historyLoadFailed", { error: history.error })) : versionFeed.length > 0 ? h(TranscriptView, {
            messages: versionFeed,
            adapterId: inspectedMember.adapterId,
            pair: `history:${history.sessionId}`,
            className: "am-mesh-body"
          }) : h("div", { className: "am-empty-card" }, tr("swarm.versionNoTranscript"))
        ) : h(
          React.Fragment,
          null,
          inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
          diffState.member === inspectedMember.name && diffState.text ? h("pre", { className: "am-diff-box" }, diffState.text) : null,
          inspectedFeed.length > 0 ? h(TranscriptView, {
            messages: inspectedFeed,
            adapterId: inspectedMember.adapterId,
            pair: inspectedMember.sessionId || inspectedMember.name,
            ...inspectedMember.sessionId ? { streamScope: `feed:${inspectedMember.sessionId}` } : {},
            className: "am-mesh-body"
          }) : h(
            "div",
            { className: "am-empty-card" },
            inspectedMember.sessionId ? tr("swarm.noLiveOutput") : tr("swarm.noActiveSession")
          ),
          h(
            "div",
            { className: "am-ctrl-group", style: { flexWrap: "nowrap", flex: "none" } },
            h("input", {
              className: "am-input",
              style: { flex: "1", minWidth: "100px", height: "28px" },
              value: postText,
              placeholder: tr("swarm.directInstructPlaceholder", { name: inspectedMember.name }),
              onChange: /* @__PURE__ */ __name((e) => setPostText(e.target.value), "onChange"),
              onKeyDown: /* @__PURE__ */ __name((e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                  e.preventDefault();
                  if (postText.trim()) void sendPost(inspectedMember.name);
                }
              }, "onKeyDown")
            }),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                disabled: Boolean(pending) || !postText.trim(),
                onClick: /* @__PURE__ */ __name(() => void sendPost(inspectedMember.name), "onClick")
              },
              tr("common.send")
            )
          )
        )
      ) : null
    );
  }
  __name(SwarmActivityTab, "SwarmActivityTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-board-tab.ts
  var SKIP_WAKE_LABELS = {
    get killed() {
      return tr("swarm.skipKilled");
    },
    get edge_paused() {
      return tr("swarm.skipEdgePaused");
    },
    get rate_limited() {
      return tr("swarm.skipRateLimited");
    },
    get epoch_budget() {
      return tr("swarm.skipEpochBudget");
    },
    get pair_hard_cap() {
      return tr("swarm.skipPairHardCap");
    },
    get text_only_hard_pause() {
      return tr("swarm.skipTextOnlyPause");
    },
    get review_round_cap() {
      return tr("swarm.skipReviewRoundCap");
    },
    get join_barrier() {
      return tr("swarm.skipJoinBarrier");
    },
    get proposed() {
      return tr("swarm.skipProposed");
    }
  };
  function isDeliveryFailureReason(reason) {
    return reason !== "join_barrier" && reason !== "proposed" && reason !== "non_waking_kind";
  }
  __name(isDeliveryFailureReason, "isDeliveryFailureReason");
  function deliveryIssues(post) {
    const skipped = (post.skippedWakes || []).filter((item) => item.reason !== "non_waking_kind");
    const hasDeliveryFailure = Boolean(post.reviewUndelivered) || skipped.some((item) => isDeliveryFailureReason(item.reason));
    return { skipped, hasDeliveryFailure };
  }
  __name(deliveryIssues, "deliveryIssues");
  function SwarmBoardTab(props) {
    const {
      detail,
      orderedMembers,
      memberByName,
      boardFilter,
      setBoardFilter,
      boardMember,
      setBoardMember,
      boardQuery,
      setBoardQuery,
      postText,
      setPostText,
      postTarget,
      setPostTarget,
      pending,
      sendPost,
      replaySeq = null,
      setReplaySeq,
      allBoardPosts
    } = props;
    const timelinePosts = allBoardPosts ?? detail.board ?? [];
    const minSeq = timelinePosts[0]?.seq ?? 0;
    const maxSeq = timelinePosts[timelinePosts.length - 1]?.seq ?? 0;
    const showTimeline = Boolean(setReplaySeq && timelinePosts.length >= 2 && maxSeq > minSeq);
    const filteredPosts = (detail.board || []).filter((post) => {
      if (boardFilter === "attention") {
        const { hasDeliveryFailure } = deliveryIssues(post);
        const important = post.priority === "urgent" || post.kind === "blocker" || post.kind === "question" || post.kind === "review_request" || hasDeliveryFailure;
        if (!important) return false;
      }
      if (boardMember) {
        const hit = post.sender === boardMember || (post.mentions || []).includes(boardMember) || (post.mentions || []).includes("all");
        if (!hit) return false;
      }
      if (boardQuery.trim()) {
        const q = boardQuery.trim().toLowerCase();
        const hay = `#${post.seq} ${post.sender || ""} ${(post.mentions || []).join(" ")} ${post.kind} ${post.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return h(
      "div",
      { className: "am-dock-body" },
      h(
        "div",
        { className: "am-board-toolbar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-on": String(boardFilter === "all"),
            onClick: /* @__PURE__ */ __name(() => setBoardFilter("all"), "onClick")
          },
          tr("swarm.filterAll")
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-on": String(boardFilter === "attention"),
            onClick: /* @__PURE__ */ __name(() => setBoardFilter("attention"), "onClick")
          },
          tr("swarm.filterAttention")
        ),
        boardMember ? (() => {
          const filterMember = memberByName.get(boardMember);
          return h(
            "span",
            {
              className: "am-board-pill",
              "data-adapter": filterMember?.adapterId || ""
            },
            filterMember?.adapterId ? h(AgentFace, { adapterId: filterMember.adapterId, size: 14 }) : null,
            h("span", null, `@${boardMember}`),
            h(
              "button",
              { type: "button", className: "am-chip-x", onClick: /* @__PURE__ */ __name(() => setBoardMember(""), "onClick") },
              "×"
            )
          );
        })() : null,
        h("input", {
          className: "am-input",
          style: { flex: "1", minWidth: "110px", height: "24px" },
          value: boardQuery,
          placeholder: tr("swarm.searchPostsPlaceholder"),
          onChange: /* @__PURE__ */ __name((e) => setBoardQuery(e.target.value), "onChange")
        })
      ),
      showTimeline ? h(
        "div",
        { className: "am-timeline-bar", "data-role": "timeline-scrubber" },
        h(
          "span",
          { className: "am-timeline-label" },
          replaySeq === null ? tr("swarm.replayLive") : tr("swarm.replayPosition", { seq: replaySeq, max: maxSeq })
        ),
        h("input", {
          type: "range",
          className: "am-timeline-range",
          min: minSeq,
          max: maxSeq,
          step: 1,
          value: replaySeq ?? maxSeq,
          "aria-label": tr("swarm.replayAria"),
          onChange: /* @__PURE__ */ __name((e) => {
            const next = Number(e.target.value);
            if (!Number.isFinite(next)) return;
            setReplaySeq?.(next >= maxSeq ? null : next);
          }, "onChange")
        }),
        replaySeq !== null ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "exit-replay",
            onClick: /* @__PURE__ */ __name(() => setReplaySeq?.(null), "onClick")
          },
          tr("swarm.backToLive")
        ) : null
      ) : null,
      filteredPosts.length === 0 ? h("div", { className: "am-empty-card" }, tr("swarm.noMatchingPosts")) : h(
        "div",
        { className: "am-swarm-board" },
        ...filteredPosts.map((post) => {
          const senderMember = post.sender ? memberByName.get(post.sender) : null;
          const { skipped, hasDeliveryFailure } = deliveryIssues(post);
          return h(
            "div",
            {
              key: post.seq,
              className: "am-post",
              "data-kind": post.kind || "",
              "data-urgent": String(post.priority === "urgent"),
              "data-undelivered": String(hasDeliveryFailure)
            },
            h(
              "div",
              { className: "am-post-head" },
              h("span", { className: "am-post-seq" }, `#${post.seq}`),
              h(BoardAgentCapsule, {
                name: post.sender,
                adapterId: senderMember?.adapterId || "",
                onClick: post.sender ? () => setBoardMember(post.sender) : void 0
              }),
              h("span", { className: "am-arrow" }, "→"),
              ...(post.mentions || []).map((target) => {
                const targetMember = target !== "all" ? memberByName.get(target) : null;
                return h(BoardAgentCapsule, {
                  key: target,
                  name: target,
                  adapterId: targetMember?.adapterId || "",
                  onClick: target !== "all" ? () => setBoardMember(target) : void 0
                });
              }),
              h(
                "span",
                { className: "am-post-meta-right" },
                h(
                  "span",
                  { className: "am-post-kind", "data-kind": post.kind || "" },
                  POST_KIND_LABELS[post.kind] || post.kind
                ),
                post.priority === "urgent" ? h(StatusPill, { tone: "err", label: tr("swarm.urgent") }) : null
              )
            ),
            post.reviewUndelivered || skipped.length > 0 ? h(
              "div",
              { className: "am-post-delivery" },
              post.reviewUndelivered ? h(
                "span",
                { className: "am-delivery-pill", "data-tone": "err" },
                tr("swarm.reviewUndelivered")
              ) : null,
              ...skipped.map((item) => {
                const failed = isDeliveryFailureReason(item.reason);
                const reasonLabel = SKIP_WAKE_LABELS[item.reason] || item.reason;
                return h(
                  "span",
                  {
                    key: `${item.memberName}:${item.reason}`,
                    className: "am-delivery-pill",
                    "data-tone": failed ? "err" : "warn"
                  },
                  `${failed ? tr("swarm.undelivered") : tr("swarm.deferred")} @${item.memberName} · ${reasonLabel}`
                );
              })
            ) : null,
            h("div", { className: "am-post-body" }, h(getMarkdown(), { text: post.body }))
          );
        })
      ),
      h(
        "div",
        { className: "am-ctrl-group", style: { flexWrap: "nowrap", marginTop: "auto", paddingTop: "6px" } },
        h(
          "select",
          {
            className: "am-select",
            style: { width: "104px", flex: "none", height: "28px" },
            value: postTarget,
            onChange: /* @__PURE__ */ __name((e) => setPostTarget(e.target.value), "onChange")
          },
          h("option", { value: SWARM_COORDINATOR }, "@coordinator"),
          h("option", { value: "all" }, "@all"),
          ...orderedMembers.filter((m) => m.name !== SWARM_COORDINATOR && m.state !== "killed").map((m) => h("option", { key: m.name, value: m.name }, `@${m.name}`))
        ),
        h("input", {
          className: "am-input",
          style: { flex: "1", minWidth: "80px", height: "28px" },
          value: postText,
          placeholder: tr("swarm.boardComposerPlaceholder"),
          onChange: /* @__PURE__ */ __name((e) => setPostText(e.target.value), "onChange"),
          onKeyDown: /* @__PURE__ */ __name((e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
              e.preventDefault();
              if (postText.trim()) void sendPost();
            }
          }, "onKeyDown")
        }),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            disabled: Boolean(pending) || !postText.trim(),
            onClick: /* @__PURE__ */ __name(() => void sendPost(), "onClick")
          },
          tr("common.send")
        )
      )
    );
  }
  __name(SwarmBoardTab, "SwarmBoardTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-efficiency.ts
  var count = /* @__PURE__ */ __name((value) => value.toLocaleString(intlLocale()), "count");
  function usage(row2) {
    if (!row2.reportedUsage) return row2.zeroUsageTurns ? tr("swarm.usageUnknown") : tr("swarm.usageNotReported");
    const total = count(row2.reportedUsage.totalTokens);
    return row2.usageTurns < row2.attempts ? tr("swarm.usageWithTurns", { total, turns: row2.usageTurns, attempts: row2.attempts }) : total;
  }
  __name(usage, "usage");
  function stat(label, value) {
    return h("div", null, h("dt", null, label), h("dd", null, value));
  }
  __name(stat, "stat");
  function timing(t) {
    const average = /* @__PURE__ */ __name((ms, n) => n ? tr("swarm.averageMs", { ms: count(Math.round(ms / n)), n }) : tr("settings.noSamples"), "average");
    return h(
      "details",
      { className: "am-eff-note" },
      h("summary", null, tr("swarm.timingHeader")),
      h("div", null, tr("swarm.timingSession", { value: average(t.startupMs, t.startups) })),
      h("div", null, tr("swarm.timingDispatch", { value: average(t.dispatchMs, t.dispatches) })),
      h("div", null, tr("swarm.timingFirstEvent", { value: average(t.firstEventMs, t.firstEvents) })),
      h("div", null, tr("swarm.timingTool", { value: average(t.toolBusyMs, t.toolTurns) })),
      h("div", null, tr("swarm.timingNote"))
    );
  }
  __name(timing, "timing");
  function snapshot({ runtime, reviews }) {
    const { totals: t } = runtime;
    const posts = t.posts + t.foldedPosts;
    const folded = posts ? t.foldedPosts / posts : 0;
    const started = new Date(runtime.startedAt).toLocaleString(intlLocale(), { hour12: false });
    const members = [...runtime.members].sort((a, b) => b.promptChars - a.promptChars);
    return h(
      React.Fragment,
      null,
      h("div", { className: "am-eff-note" }, tr("swarm.runSince", { started })),
      h(
        "dl",
        { className: "am-eff-stats" },
        stat(tr("swarm.statAttempts"), count(t.attempts)),
        stat(tr("swarm.statPromptChars"), count(t.promptChars)),
        stat(tr("swarm.statPeak"), count(t.peakPromptChars))
      ),
      h("div", null, tr("swarm.turnOutcomes", { completed: t.completed, inFlight: t.inFlight, cancelled: t.cancelled, failed: t.failed })),
      t.failedToolCalls ? h(
        "div",
        { className: "am-eff-warning" },
        tr("swarm.toolFailures", { count: count(t.failedToolCalls) })
      ) : null,
      timing(t),
      t.attempts ? h(
        React.Fragment,
        null,
        h("div", { className: "am-eff-title" }, tr("swarm.memberCost"), h("span", null, tr("swarm.sortedByPromptChars"))),
        h(
          "table",
          { "aria-label": tr("swarm.memberCost") },
          h("thead", null, h("tr", null, ...[tr("swarm.roleMember"), tr("swarm.colTurns"), tr("swarm.statPromptChars"), "Token"].map((label) => h("th", { key: label, scope: "col" }, label)))),
          h("tbody", null, ...members.map((m) => h(
            "tr",
            { key: m.name },
            h("th", { scope: "row" }, m.name, m.role === "coordinator" ? h("small", null, tr("swarm.roleCoordinator")) : null),
            h("td", null, count(m.attempts)),
            h(
              "td",
              null,
              count(m.promptChars),
              h(
                "div",
                { className: "am-eff-track", "aria-hidden": true },
                h("div", { style: { width: `${100 * m.promptChars / (members[0].promptChars || 1)}%` } })
              )
            ),
            h("td", null, usage(m))
          )))
        ),
        h("div", { className: "am-eff-note" }, t.reportedUsage ? tr("swarm.tokensReported", { total: usage(t), input: count(t.reportedUsage.inputTokens), output: count(t.reportedUsage.outputTokens) }) : t.zeroUsageTurns ? tr("swarm.noTokenStats") : tr("swarm.tokensNotReported")),
        t.zeroUsageTurns ? h(
          "div",
          { className: "am-eff-note" },
          tr("swarm.zeroUsageTurns", { count: count(t.zeroUsageTurns) })
        ) : null,
        h("div", { className: "am-eff-title" }, tr("swarm.boardMessages"), h("span", null, posts ? tr("swarm.foldedPercent", { percent: Math.round(folded * 100) }) : tr("swarm.noMessages"))),
        posts ? h(
          "div",
          { className: "am-eff-track", "aria-hidden": true },
          h("div", { style: { width: `${100 * folded}%` } })
        ) : null,
        posts ? h("div", null, tr("swarm.postsDelivered", { posts: count(t.posts), folded: count(t.foldedPosts), chars: count(t.foldedBodyChars) })) : null
      ) : h("div", { className: "am-eff-note" }, tr("swarm.noTurnsYet")),
      h("div", { className: "am-eff-title" }, tr("swarm.taskReviews"), h("span", null, tr("swarm.boardHistory"))),
      !reviews.completeHistory ? h("div", { className: "am-eff-warning" }, tr("swarm.boardHistoryIncomplete")) : null,
      reviews.assigned ? h(
        React.Fragment,
        null,
        h(
          "dl",
          { className: "am-eff-stats" },
          stat(tr("swarm.passedAssigned"), `${reviews.passed} / ${reviews.assigned}`),
          stat(tr("swarm.pendingCount"), count(reviews.pending)),
          stat(tr("swarm.returnedCount"), count(reviews.returned))
        ),
        h("div", null, tr("swarm.reviewSummary", { submitted: reviews.submitted, firstPass: reviews.firstPass, afterRework: reviews.passedAfterRework }))
      ) : h("div", { className: "am-eff-note" }, tr("swarm.noFormalReviews")),
      reviews.undelivered ? h("div", { className: "am-eff-warning" }, tr("swarm.undeliveredHandoffs", { count: reviews.undelivered })) : null
    );
  }
  __name(snapshot, "snapshot");
  function EfficiencyPanel({ swarmId }) {
    const [refresh, setRefresh] = React.useState(0);
    const [state, setState] = React.useState({ busy: true });
    React.useEffect(() => {
      const controller = new AbortController();
      const { signal } = controller;
      const load = /* @__PURE__ */ __name(async () => {
        try {
          const data = await apiJson(
            `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/metrics`,
            { signal }
          );
          if (signal.aborted) return;
          if (data?.swarmId !== swarmId || !data.runtime?.totals || !Array.isArray(data.runtime.members) || !data.reviews) {
            throw new Error("Invalid metrics response");
          }
          setState({ data, updated: (/* @__PURE__ */ new Date()).toLocaleTimeString(intlLocale(), { hour12: false }), busy: false });
        } catch (error) {
          if (signal.aborted) return;
          const message = describeError(error, tr("swarm.metricsLoadFailed"));
          setState((prev) => ({ ...prev, busy: false, error: message }));
        }
      }, "load");
      void load();
      return () => controller.abort();
    }, [swarmId, refresh]);
    return h(
      "section",
      { className: "am-eff", "aria-label": tr("swarm.efficiency"), "aria-busy": state.busy },
      h(
        "div",
        { className: "am-eff-line" },
        h("span", { role: "status" }, state.updated ? tr("swarm.lastUpdated", { time: state.updated }) : state.busy ? tr("swarm.loadingStats") : tr("swarm.efficiency")),
        h("button", {
          type: "button",
          className: "am-btn tiny",
          disabled: state.busy,
          onClick: /* @__PURE__ */ __name(() => {
            setState((prev) => ({ ...prev, busy: true, error: void 0 }));
            setRefresh((n) => n + 1);
          }, "onClick")
        }, state.busy ? tr("swarm.loadingEllipsis") : state.error ? tr("common.retry") : tr("common.refresh"))
      ),
      state.error ? h(
        "div",
        { role: "alert", className: "am-eff-warning" },
        state.error,
        state.data ? tr("swarm.stillShowingLast") : ""
      ) : null,
      state.data ? snapshot(state.data) : null
    );
  }
  __name(EfficiencyPanel, "EfficiencyPanel");
  function SwarmPaneHeader({ swarmId, full, boardCount, tab, setTab }) {
    const [open, setOpen] = React.useState(false);
    const tabButton = /* @__PURE__ */ __name((id, label) => h("button", {
      type: "button",
      className: "am-tab",
      "data-active": String(tab === id),
      onClick: /* @__PURE__ */ __name(() => setTab(id), "onClick")
    }, label), "tabButton");
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "am-dock-tabs" },
        full ? tabButton("activity", tr("swarm.liveActivity")) : tabButton("graph", tr("swarm.workGraph")),
        tabButton("board", tr("swarm.boardTab", { count: boardCount })),
        h("button", {
          type: "button",
          className: "am-eff-toggle",
          "aria-expanded": open,
          onClick: /* @__PURE__ */ __name(() => setOpen((value) => !value), "onClick")
        }, tr("swarm.efficiency"))
      ),
      open ? h(EfficiencyPanel, { key: swarmId, swarmId }) : null
    );
  }
  __name(SwarmPaneHeader, "SwarmPaneHeader");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-signals.ts
  function memberSignals(member, detail, s) {
    const activity = member.sessionId && s?.activityBySession.get(member.sessionId) || null;
    const planEntry = (activity?.plan || []).find((entry) => entry.status === "in_progress");
    const approval = s?.pendingApprovals.find((item) => item.sessionId === member.sessionId) || null;
    const board = detail.board || [];
    const undelivered = board.filter(
      (post) => post.seq > member.deliveredSeq && post.seq <= member.pendingWakeSeq && post.sender !== member.name
    );
    const lastUndelivered = undelivered[undelivered.length - 1] || null;
    const ownLast = [...board].reverse().find((post) => post.sender === member.name) || null;
    const asksCoordinator = member.state === "waiting" && ownLast && (ownLast.kind === "question" || ownLast.kind === "blocker") && (ownLast.mentions || []).includes(SWARM_COORDINATOR);
    return {
      doing: activity?.lastTool?.title || "",
      plan: planEntry?.content || "",
      blocked: approval ? tr("swarm.signalAwaitingApproval", { title: approval.title }) : asksCoordinator ? tr("swarm.signalAwaitingCoordinator") : "",
      waitingFor: lastUndelivered ? lastUndelivered.sender || tr("swarm.senderYou") : ""
    };
  }
  __name(memberSignals, "memberSignals");
  function directedEdges(detail) {
    const board = detail.board || [];
    const members = new Map(
      (detail.members || []).map((member) => [member.name, member])
    );
    const latestPairs = /* @__PURE__ */ new Set();
    for (let index = board.length - 1; index >= 0; index -= 1) {
      const post = board[index];
      if (!post.sender) continue;
      const targets = (post.mentions || []).filter(
        (name) => name && name !== "all" && name !== post.sender && members.has(name)
      );
      if (targets.length === 0) continue;
      for (const target of targets) {
        latestPairs.add([post.sender, target].sort().join("|"));
      }
      break;
    }
    const result = [];
    for (const edge of detail.edges || []) {
      const [a, b] = String(edge.pairKey || "").split("|");
      if (!a || !b) continue;
      let from = "";
      for (let index = board.length - 1; index >= 0; index -= 1) {
        const post = board[index];
        if (post.sender === a && (post.mentions || []).includes(b)) {
          from = a;
          break;
        }
        if (post.sender === b && (post.mentions || []).includes(a)) {
          from = b;
          break;
        }
      }
      if (!from) {
        if (members.get(b)?.spawnedBy === a) from = a;
        else if (members.get(a)?.spawnedBy === b) from = b;
      }
      result.push({
        pairKey: edge.pairKey,
        from: from || a,
        to: from === a ? b : from === b ? a : b,
        directed: Boolean(from),
        hops: edge.totalHops || 0,
        paused: Boolean(edge.paused),
        pauseReason: edge.pauseReason || "",
        latest: latestPairs.has(edge.pairKey)
      });
    }
    return result;
  }
  __name(directedEdges, "directedEdges");

  // packages/dsh-plugin-agent-mesh/ui/src/components/topology.ts
  var TOPO_NODE_W = 264;
  var TOPO_NODE_H = 126;
  var TOPO_AVATAR_R = 18;
  var TOPO_GAP_X = 20;
  var TOPO_GAP_Y = 36;
  var TOPO_PAD_X = 12;
  var TOPO_PAD_Y = 12;
  var TOPO_STATUS_META = {
    working: { get label() {
      return tr("swarm.topoWorking");
    }, color: "#f59e0b" },
    waiting: { get label() {
      return tr("swarm.topoStandby");
    }, color: "#22c55e" },
    queued: { get label() {
      return tr("swarm.topoWaiting");
    }, color: "#6b7280" },
    spawning: { get label() {
      return tr("swarm.topoStarting");
    }, color: "#f59e0b" },
    proposed: { get label() {
      return tr("common.statusProposed");
    }, color: "#9ca3af" },
    stopped: { get label() {
      return tr("common.statusPaused");
    }, color: "#f59e0b" },
    failed: { get label() {
      return tr("common.statusFailed");
    }, color: "#dc2626" },
    killed: { get label() {
      return tr("common.statusKilled");
    }, color: "#9ca3af" }
  };
  var IDLE_FOLD_THRESHOLD = 3;
  function isFoldableIdleMember(member, detail, postedSenders, edgePeers, selectedName) {
    if (!detail) return false;
    if (member.role === "coordinator") return false;
    if (member.state !== "waiting" || !member.sessionId) return false;
    if (member.name === selectedName || Boolean(member.lastError)) return false;
    if ((Number(member.sessionTurnCount) || 0) > 0) return false;
    if (postedSenders.has(member.name) || edgePeers.has(member.name)) return false;
    const gate = detail.gates?.[member.name];
    if (gate?.passed && gate.unmerged) return false;
    const health = detail.worktreeHealth?.[member.name];
    if (health && health.state !== "ok") return false;
    return true;
  }
  __name(isFoldableIdleMember, "isFoldableIdleMember");
  function formatFoldAdapterSummary(members) {
    const counts = /* @__PURE__ */ new Map();
    for (const member of members) {
      const label = displayAdapterName(member.adapterId);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, count2]) => `${count2} ${label}`).join(" · ");
  }
  __name(formatFoldAdapterSummary, "formatFoldAdapterSummary");
  function stopClick(event, action) {
    event?.stopPropagation?.();
    action();
  }
  __name(stopClick, "stopClick");
  function nodeSummary(member, detail, s) {
    if (member.state === "proposed") {
      return { kind: "plan", text: member.brief || member.scopeSummary || tr("swarm.proposalClickToEdit") };
    }
    const health = detail?.worktreeHealth?.[member.name];
    if (health && health.state !== "ok") {
      return {
        kind: "blocked",
        text: tr("swarm.topoWorktreeHealth", {
          problem: health.state === "missing" ? tr("swarm.worktreeMissing") : tr("swarm.worktreeInvalid"),
          detail: health.message || tr("swarm.topoCheckDirectory")
        })
      };
    }
    if (member.lastError) return { kind: "blocked", text: tr("swarm.signalError", { error: member.lastError }) };
    if (member.state === "stopped") return { kind: "paused", text: tr("swarm.pausedWakeBlocked") };
    if (detail && s) {
      const signals = memberSignals(member, detail, s);
      if (signals.blocked) return { kind: "blocked", text: signals.blocked };
      if (signals.doing) return { kind: "doing", text: signals.doing };
      if (signals.waitingFor) return { kind: "waiting", text: tr("swarm.waitingForMember", { member: signals.waitingFor }) };
      if (signals.plan) return { kind: "plan", text: signals.plan };
    }
    if (member.lastSummary) return { kind: "doing", text: member.lastSummary };
    if (member.role === "coordinator") return { kind: "scope", text: tr("swarm.coordinatorRole") };
    return { kind: "scope", text: member.scopeSummary || member.brief || tr("swarm.ready") };
  }
  __name(nodeSummary, "nodeSummary");
  var SwarmTopologyInner = /* @__PURE__ */ __name(function SwarmTopology(props) {
    const members = props.members || [];
    const edges = props.edges || [];
    if (members.length === 0) return null;
    const postedSenders = /* @__PURE__ */ new Set();
    for (const post of props.detail?.board || []) {
      if (post.sender) postedSenders.add(post.sender);
    }
    const edgePeers = /* @__PURE__ */ new Set();
    for (const edge of edges) {
      if (edge.from) edgePeers.add(edge.from);
      if (edge.to) edgePeers.add(edge.to);
    }
    const rows = [];
    for (const member of members) {
      const depth = Number(member.depth) || 0;
      if (!rows[depth]) rows[depth] = [];
      rows[depth].push(member);
    }
    const levels = rows.filter(Boolean).map((row2) => row2.slice().sort((a, b) => a.name.localeCompare(b.name)));
    let totalFoldable = 0;
    const rowLayouts = levels.map((row2, rowIndex) => {
      const foldable = row2.filter(
        (member) => isFoldableIdleMember(member, props.detail, postedSenders, edgePeers, props.selectedName)
      );
      if (foldable.length >= IDLE_FOLD_THRESHOLD) {
        totalFoldable += foldable.length;
      }
      if (!props.idleFoldExpanded && foldable.length >= IDLE_FOLD_THRESHOLD) {
        const foldedSet = new Set(foldable.map((m) => m.name));
        const visible = row2.filter((m) => !foldedSet.has(m.name));
        return { visible, folded: foldable, rowIndex };
      }
      return { visible: row2, folded: [], rowIndex };
    });
    const slotCountOf = /* @__PURE__ */ __name((layout) => layout.visible.length + (layout.folded.length > 0 ? 1 : 0), "slotCountOf");
    const innerWidth = Math.max(
      TOPO_NODE_W,
      ...rowLayouts.map((layout) => {
        const count2 = slotCountOf(layout);
        return count2 > 0 ? count2 * TOPO_NODE_W + (count2 - 1) * TOPO_GAP_X : TOPO_NODE_W;
      })
    );
    const width = innerWidth + TOPO_PAD_X * 2;
    const height = rowLayouts.length * TOPO_NODE_H + (rowLayouts.length - 1) * TOPO_GAP_Y + TOPO_PAD_Y * 2;
    const boxes = /* @__PURE__ */ new Map();
    const foldBoxes = [];
    rowLayouts.forEach((layout) => {
      const count2 = slotCountOf(layout);
      const rowWidth = count2 * TOPO_NODE_W + Math.max(0, count2 - 1) * TOPO_GAP_X;
      const left = TOPO_PAD_X + (innerWidth - rowWidth) / 2;
      const y = TOPO_PAD_Y + layout.rowIndex * (TOPO_NODE_H + TOPO_GAP_Y);
      layout.visible.forEach((member, index) => {
        boxes.set(member.name, {
          x: left + index * (TOPO_NODE_W + TOPO_GAP_X),
          y,
          member
        });
      });
      if (layout.folded.length > 0) {
        foldBoxes.push({
          id: `idle-fold-${layout.rowIndex}`,
          x: left + layout.visible.length * (TOPO_NODE_W + TOPO_GAP_X),
          y,
          members: layout.folded
        });
      }
    });
    const markerId = `am-arrow-${props.id || "swarm"}`;
    const latestMarkerId = `${markerId}-latest`;
    const lines = edges.filter((edge) => boxes.has(edge.from) && boxes.has(edge.to));
    const existingPairs = new Set(lines.map((edge) => edge.pairKey));
    const spawnLinks = members.filter((member) => {
      if (!member.spawnedBy || !boxes.has(member.spawnedBy) || !boxes.has(member.name)) {
        return false;
      }
      const pairKey = [member.spawnedBy, member.name].sort().join("|");
      return !existingPairs.has(pairKey);
    }).map((member) => ({
      from: member.spawnedBy,
      to: member.name,
      proposed: member.state === "proposed"
    }));
    const foldSpawnLinks = [];
    for (const foldBox of foldBoxes) {
      const seenParents = /* @__PURE__ */ new Set();
      for (const member of foldBox.members) {
        const parentName = member.spawnedBy;
        if (!parentName || seenParents.has(parentName)) continue;
        const parentBox = boxes.get(parentName);
        if (!parentBox) continue;
        seenParents.add(parentName);
        foldSpawnLinks.push({ from: parentBox, to: foldBox, parentName });
      }
    }
    const buildConnectorPath = /* @__PURE__ */ __name((from, to) => {
      const sameRow = from.y === to.y;
      if (sameRow) {
        const cy = from.y + TOPO_NODE_H / 2;
        const leftToRight = from.x < to.x;
        const x12 = leftToRight ? from.x + TOPO_NODE_W + 2 : from.x - 2;
        const x22 = leftToRight ? to.x - 2 : to.x + TOPO_NODE_W + 2;
        const midX = (x12 + x22) / 2;
        return { d: `M ${x12} ${cy} Q ${midX} ${cy - 18}, ${x22} ${cy}`, sameRow: true };
      }
      const down = to.y >= from.y;
      const x1 = from.x + TOPO_NODE_W / 2;
      const y1 = down ? from.y + TOPO_NODE_H : from.y;
      const x2 = to.x + TOPO_NODE_W / 2;
      const y2 = down ? to.y : to.y + TOPO_NODE_H;
      const midY = (y1 + y2) / 2;
      return { d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`, sameRow: false };
    }, "buildConnectorPath");
    const disabled = Boolean(props.pending);
    return h(
      "div",
      {
        className: "am-topo-viewport",
        role: "region",
        "aria-label": tr("swarm.topologyAria")
      },
      h(
        "div",
        {
          className: "am-topo-canvas",
          style: { width: `${width}px`, height: `${height}px` }
        },
        h(
          "svg",
          {
            className: "am-topo am-topo-layer",
            viewBox: `0 0 ${width} ${height}`,
            width: String(width),
            height: String(height),
            "aria-hidden": "true"
          },
          h(
            "defs",
            null,
            h(
              "marker",
              {
                id: markerId,
                viewBox: "0 0 10 10",
                refX: 8,
                refY: 5,
                markerWidth: 6,
                markerHeight: 6,
                orient: "auto-start-reverse"
              },
              h("path", { d: "M0 0L10 5L0 10z", fill: "currentColor" })
            ),
            h(
              "marker",
              {
                id: latestMarkerId,
                viewBox: "0 0 10 10",
                refX: 8,
                refY: 5,
                markerWidth: 6,
                markerHeight: 6,
                orient: "auto-start-reverse"
              },
              h("path", { d: "M0 0L10 5L0 10z", fill: "var(--am-accent, #2563eb)" })
            )
          ),
          ...spawnLinks.map((link) => {
            const from = boxes.get(link.from);
            const to = boxes.get(link.to);
            const { d } = buildConnectorPath(from, to);
            return h(
              "path",
              {
                key: `spawn:${link.from}->${link.to}`,
                className: `am-topo-spawn${link.proposed ? " proposed" : ""}`,
                d
              },
              h("title", null, tr("swarm.dispatchedLink", { from: link.from, to: link.to }))
            );
          }),
          ...foldSpawnLinks.map((link) => {
            const { d } = buildConnectorPath(link.from, link.to);
            return h(
              "path",
              {
                key: `spawn-fold:${link.parentName}->${link.to.id}`,
                className: "am-topo-spawn",
                d
              },
              h("title", null, tr("swarm.dispatchedStandby", { parent: link.parentName, count: link.to.members.length }))
            );
          }),
          ...lines.map((edge) => {
            const from = boxes.get(edge.from);
            const to = boxes.get(edge.to);
            const { d, sameRow } = buildConnectorPath(from, to);
            const isLatest = Boolean(edge.latest && !edge.paused);
            const strokeWidth = Number(
              Math.min(4, 1.4 + Math.log2(Math.max(1, edge.hops || 1)) * 0.75).toFixed(2)
            );
            return h(
              "path",
              {
                key: edge.pairKey,
                className: `am-topo-edge${sameRow ? " peer" : ""}${edge.paused ? " paused" : ""}${isLatest ? " latest" : ""}`,
                d,
                strokeWidth,
                "data-pair": edge.pairKey,
                markerEnd: edge.directed ? `url(#${isLatest ? latestMarkerId : markerId})` : void 0
              },
              h(
                "title",
                null,
                tr("swarm.edgeTitle", {
                  from: edge.from,
                  arrow: edge.directed ? "→" : "↔",
                  to: edge.to,
                  hops: edge.hops,
                  latest: isLatest ? tr("swarm.edgeLatestSuffix") : "",
                  paused: edge.paused ? tr("swarm.edgePausedSuffix", { reason: edge.pauseReason || tr("swarm.edgeUnknownReason") }) : ""
                })
              )
            );
          })
        ),
        ...[...boxes.values()].map((box) => {
          const member = box.member;
          const st = TOPO_STATUS_META[member.state] || {
            label: STATUS_LABELS[member.state] || String(member.state || ""),
            color: "#9ca3af"
          };
          const isProposed = member.state === "proposed";
          const isPaused = member.state === "stopped";
          const isParked = member.role !== "coordinator" && member.state === "waiting" && !member.sessionId;
          const gate = props.detail?.gates?.[member.name] ?? null;
          const showGreenGate = Boolean(
            gate?.passed && gate.unmerged && member.worktreePath && member.sessionId
          );
          const health = props.detail?.worktreeHealth?.[member.name];
          const canPause = member.role !== "coordinator" && !isProposed && !isParked && member.state !== "killed" && member.state !== "spawning";
          const canAddChild = Number(member.depth) < 2 && member.state !== "killed" && !isProposed;
          const turns = Number(member.sessionTurnCount) || 0;
          const versions = member.sessionHistory ?? [];
          const summary = nodeSummary(member, props.detail, props.s);
          const metaParts = [
            displayAdapterName(member.adapterId),
            member.model ? shorten(member.model, 16) : null,
            turns > 0 && turns < 8 ? tr("common.statTurns", { turns }) : null,
            member.permission === "read_only" ? tr("common.modeReadOnly") : null
          ].filter(Boolean);
          const scopeLine = member.scopeSummary && member.scopeSummary !== summary.text ? member.scopeSummary : null;
          const actions = [];
          if (isProposed) {
            if (props.onApproveProposal) {
              actions.push(
                h(
                  "button",
                  {
                    key: "approve",
                    type: "button",
                    className: "am-btn tiny primary",
                    "data-action": "approve-node",
                    disabled,
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onApproveProposal?.(member.name, "start")), "onClick")
                  },
                  tr("swarm.approve")
                )
              );
            }
            if (props.onEditProposal) {
              actions.push(
                h(
                  "button",
                  {
                    key: "edit",
                    type: "button",
                    className: "am-btn tiny",
                    "data-action": "edit-node",
                    disabled,
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onEditProposal?.(member.name)), "onClick")
                  },
                  tr("common.edit")
                )
              );
            }
            if (props.onDeleteProposal) {
              actions.push(
                h(
                  "button",
                  {
                    key: "delete",
                    type: "button",
                    className: "am-btn tiny danger",
                    "data-action": "delete-node",
                    disabled,
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onDeleteProposal?.(member.name)), "onClick")
                  },
                  tr("swarm.deleteShort")
                )
              );
            }
          } else if (isParked) {
            if (props.coldResumeEnabled && props.onResume && recoveryNode(props.detail, member)) {
              actions.push(
                h(
                  "button",
                  {
                    key: "cold-resume",
                    type: "button",
                    className: "am-btn tiny primary",
                    "data-action": "resume-cold-member",
                    disabled: disabled || Boolean(memberStartup(props.s, props.detail?.swarm.id, member.name)) || props.detail?.memberPhases?.[member.name] === "starting",
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onResume?.(member.name)), "onClick")
                  },
                  tr("swarm.continue")
                )
              );
            } else if (props.onStartParked) {
              actions.push(
                h(
                  "button",
                  {
                    key: "start-parked",
                    type: "button",
                    className: "am-btn tiny primary",
                    "data-action": "start-parked-node",
                    disabled,
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onStartParked?.(member.name)), "onClick")
                  },
                  tr("swarm.start")
                )
              );
            }
          } else {
            if (canPause && (isPaused ? props.onResume : props.onPause)) {
              actions.push(
                h(
                  "button",
                  {
                    key: "toggle-pause",
                    type: "button",
                    className: isPaused ? "am-btn tiny primary" : "am-btn tiny",
                    "data-role": isPaused ? "resume" : "pause",
                    disabled,
                    title: isPaused ? tr("swarm.resumeShortTitle") : tr("swarm.pauseShortTitle"),
                    onClick: /* @__PURE__ */ __name((e) => stopClick(
                      e,
                      () => isPaused ? props.onResume?.(member.name) : props.onPause?.(member.name)
                    ), "onClick")
                  },
                  isPaused ? tr("swarm.continue") : tr("swarm.pause")
                )
              );
            }
            if (canAddChild && props.onAddChild) {
              actions.push(
                h(
                  "button",
                  {
                    key: "add-child",
                    type: "button",
                    className: "am-btn tiny",
                    "data-role": "add-child",
                    disabled,
                    title: tr("swarm.addChildShortTitle", { member: member.name }),
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onAddChild?.(member.name)), "onClick")
                  },
                  tr("swarm.addChild")
                )
              );
            }
            if (showGreenGate && props.onDiffMerge) {
              actions.push(
                h(
                  "button",
                  {
                    key: "diff-merge",
                    type: "button",
                    className: "am-btn tiny primary",
                    "data-role": "diff-merge",
                    disabled,
                    title: tr("swarm.diffMergeShortTitle"),
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onDiffMerge?.(member)), "onClick")
                  },
                  tr("swarm.diffMerge")
                )
              );
            } else if (props.selectedName === member.name && member.branch && member.sessionId && props.onOpenDiff) {
              actions.push(
                h(
                  "button",
                  {
                    key: "diff",
                    type: "button",
                    className: "am-btn tiny",
                    "data-role": "open-diff",
                    disabled,
                    title: tr("swarm.memberDiffTitle"),
                    onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onOpenDiff?.(member)), "onClick")
                  },
                  "Diff"
                )
              );
            }
            if (props.selectedName === member.name && member.role !== "coordinator" && member.state !== "killed") {
              if (props.onRollover) {
                actions.push(
                  h(
                    "button",
                    {
                      key: "rollover",
                      type: "button",
                      className: "am-btn tiny",
                      "data-role": "rollover",
                      disabled,
                      title: tr("swarm.rolloverTitle"),
                      onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onRollover?.(member.name)), "onClick")
                    },
                    tr("swarm.newSession")
                  )
                );
              }
              if (props.onRetire) {
                actions.push(
                  h(
                    "button",
                    {
                      key: "retire",
                      type: "button",
                      className: "am-btn tiny danger",
                      "data-role": "retire",
                      disabled,
                      title: tr("swarm.stopMemberShortTitle"),
                      onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onRetire?.(member.name)), "onClick")
                    },
                    tr("swarm.remove")
                  )
                );
              }
            }
          }
          return h(
            "div",
            {
              key: member.name,
              role: "button",
              tabIndex: 0,
              className: "am-topo-node",
              style: {
                left: `${box.x}px`,
                top: `${box.y}px`,
                width: `${TOPO_NODE_W}px`,
                minHeight: `${TOPO_NODE_H}px`
              },
              "data-role": member.role,
              "data-depth": String(member.depth ?? 0),
              "data-state": member.state,
              "data-adapter": member.adapterId,
              "data-clickable": String(Boolean(props.onSelectMember)),
              "data-selected": String(props.selectedName === member.name),
              "data-proposed": String(isProposed),
              "data-paused": String(isPaused),
              "data-gate": showGreenGate ? "passed" : gate ? "failed" : void 0,
              ...health && health.state !== "ok" ? { "data-health": health.state } : {},
              title: `@${member.name} · d${member.depth} · ${displayAdapterName(member.adapterId)}${member.model ? ` · ${member.model}` : ""} · ${st.label}${turns > 0 ? tr("swarm.turnsSuffix", { turns }) : ""}${member.scopeSummary ? tr("swarm.scopeLine", { scope: member.scopeSummary }) : ""}${member.branch ? tr("swarm.branchLine", { branch: member.branch }) : ""}`,
              onClick: props.onSelectMember ? () => props.onSelectMember?.(member.name) : void 0,
              onKeyDown: props.onSelectMember ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault?.();
                  props.onSelectMember?.(member.name);
                }
              } : void 0
            },
            h("span", { className: "am-topo-spine", style: { background: st.color } }),
            h(
              "div",
              { className: "am-topo-card-head" },
              h(
                "span",
                { className: "am-topo-avatar-bg" },
                h(AgentFace, { adapterId: member.adapterId, size: TOPO_AVATAR_R * 2 })
              ),
              h(
                "div",
                { className: "am-topo-card-id" },
                h("span", { className: "am-topo-name" }, `@${shorten(member.name, 18)}`),
                h("span", { className: "am-topo-meta" }, metaParts.join(" · "))
              ),
              versions.length > 1 && props.onInspectActivity ? h(
                "button",
                {
                  key: "version",
                  type: "button",
                  className: "am-topo-ver-pill",
                  "data-role": "open-versions",
                  title: tr("swarm.versionsTitle", { count: versions.length }),
                  onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onInspectActivity?.(member.name)), "onClick")
                },
                `v${member.activeVersion ?? versions.length}`
              ) : null,
              h(
                "span",
                { className: "am-topo-status-pill" },
                h("span", { className: "am-topo-status-dot", style: { background: st.color } }),
                h("span", { className: "am-topo-status" }, st.label)
              )
            ),
            h(
              "div",
              {
                className: "am-topo-card-summary",
                "data-kind": summary.kind,
                title: summary.text
              },
              memberPill(props.s, props.detail, member),
              showGreenGate ? h("span", { className: "am-gate-badge", "data-role": "gate" }, tr("swarm.gatePassedBadge")) : null,
              turns >= 8 ? h(
                "span",
                { className: "am-topo-chip", "data-tone": "warn" },
                tr("swarm.turnsSuggestRollover", { turns })
              ) : null,
              h("span", { className: "am-topo-card-summary-text" }, summary.text)
            ),
            scopeLine ? h(
              "div",
              { className: "am-topo-card-scope", title: scopeLine },
              scopeLine
            ) : null,
            actions.length > 0 ? h("div", { className: "am-topo-actions" }, ...actions) : null
          );
        }),
        ...foldBoxes.map((foldBox) => {
          const namesPreview = foldBox.members.map((m) => `@${m.name}`).join(", ");
          return h(
            "div",
            {
              key: foldBox.id,
              className: "am-topo-node am-topo-fold",
              "data-role": "idle-fold",
              style: {
                left: `${foldBox.x}px`,
                top: `${foldBox.y}px`,
                width: `${TOPO_NODE_W}px`,
                height: `${TOPO_NODE_H}px`
              },
              title: tr("swarm.foldedTitle", { count: foldBox.members.length, names: namesPreview })
            },
            h("span", { className: "am-topo-spine", style: { background: "#22c55e" } }),
            h(
              "div",
              { className: "am-topo-card-head" },
              h(
                "div",
                { className: "am-topo-card-id" },
                h("span", { className: "am-topo-name" }, tr("swarm.foldedLabel", { count: foldBox.members.length })),
                h("span", { className: "am-topo-meta" }, formatFoldAdapterSummary(foldBox.members))
              )
            ),
            h(
              "div",
              { className: "am-topo-card-scope", title: namesPreview },
              shorten(namesPreview, 36)
            ),
            props.onToggleIdleFold ? h(
              "div",
              { className: "am-topo-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  "data-action": "expand-idle-fold",
                  onClick: /* @__PURE__ */ __name((e) => stopClick(e, () => props.onToggleIdleFold?.()), "onClick")
                },
                tr("swarm.expandCount", { count: foldBox.members.length })
              )
            ) : null
          );
        })
      ),
      props.idleFoldExpanded && totalFoldable >= IDLE_FOLD_THRESHOLD && props.onToggleIdleFold ? h(
        "div",
        { className: "am-topo-fold-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "collapse-idle-fold",
            onClick: /* @__PURE__ */ __name(() => props.onToggleIdleFold?.(), "onClick")
          },
          tr("swarm.foldMembers", { count: totalFoldable })
        )
      ) : null
    );
  }, "SwarmTopology");
  var swarmTopologyMemo = null;
  function getSwarmTopology() {
    return swarmTopologyMemo ??= memoComponent(SwarmTopologyInner);
  }
  __name(getSwarmTopology, "getSwarmTopology");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-proposal-card.ts
  function draftOf(member) {
    return {
      adapterId: member.adapterId,
      model: member.model || "",
      reasoningEffort: member.reasoningEffort || "",
      permission: member.permission,
      workspaceMode: member.workspaceMode,
      brief: member.brief || member.scopeSummary || ""
    };
  }
  __name(draftOf, "draftOf");
  function withCurrent(options, current) {
    if (!current || options.some((option) => option.id === current)) return options;
    return [{ id: current, label: current }, ...options];
  }
  __name(withCurrent, "withCurrent");
  function adapterOptions(adapters, current) {
    if (!current || adapters.some((adapter) => adapter.id === current)) return adapters;
    return [
      {
        id: current,
        title: current,
        tier: "native-acp",
        protocol: "acp",
        primary: false,
        found: true,
        enabled: true,
        command: "",
        args: [],
        quotaSupport: "unsupported"
      },
      ...adapters
    ];
  }
  __name(adapterOptions, "adapterOptions");
  function SwarmProposalCard(props) {
    const { member, adapters, pending } = props;
    const [editing, setEditing] = React.useState(false);
    const [draft, setDraft] = React.useState(() => draftOf(member));
    const adapter = adapters.find((entry) => entry.id === draft.adapterId) || null;
    const caps = extractCaps(adapter, null);
    const modelOptions = withCurrent(caps.models?.options || [], draft.model);
    const effortOptions = withCurrent(caps.efforts?.options || [], draft.reasoningEffort);
    const update = /* @__PURE__ */ __name((patch) => setDraft((prev) => ({ ...prev, ...patch })), "update");
    const openEditor = /* @__PURE__ */ __name(() => {
      if (!editing) setDraft(draftOf(member));
      setEditing((value) => !value);
    }, "openEditor");
    const save = /* @__PURE__ */ __name(() => {
      if (!draft.brief.trim()) return;
      const patch = {
        adapterId: draft.adapterId,
        model: draft.model.trim() || null,
        reasoningEffort: draft.reasoningEffort.trim() || null,
        permission: draft.permission,
        workspaceMode: draft.workspaceMode,
        brief: draft.brief.trim()
      };
      props.onSave(member.name, patch);
    }, "save");
    const disabled = Boolean(pending);
    return h(
      "div",
      {
        key: member.name,
        className: "am-proposal-card",
        "data-proposed": "true",
        "data-editing": String(editing),
        "data-role": "proposal-card"
      },
      h(
        "div",
        {
          className: "am-proposal-card-head",
          role: "button",
          tabIndex: 0,
          "data-role": "proposal-edit-toggle",
          title: editing ? tr("swarm.collapseInlineEdit") : tr("swarm.clickToInlineEdit"),
          onClick: openEditor,
          onKeyDown: /* @__PURE__ */ __name((event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openEditor();
            }
          }, "onKeyDown")
        },
        h(
          "div",
          { className: "am-row-title", style: { flexWrap: "wrap" } },
          h(AgentFace, { adapterId: member.adapterId, size: 16 }),
          `@${member.name}`,
          h(StatusPill, { status: "proposed" }),
          h(
            "span",
            { className: "am-dim" },
            [
              displayAdapterName(member.adapterId),
              member.model,
              member.reasoningEffort ? tr("swarm.effortChip", { effort: localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort) }) : null,
              member.permission === "read_only" ? tr("common.modeReadOnly") : null,
              member.workspaceMode === "worktree" ? tr("chat.wsIsolatedTitle") : null
            ].filter(Boolean).join(" · ")
          )
        ),
        h(
          "div",
          { className: "am-proposal-brief" },
          member.brief || member.scopeSummary || tr("swarm.noTaskBrief")
        ),
        h(
          "div",
          { className: "am-dim", "data-role": "proposal-edit-hint" },
          editing ? tr("swarm.collapseInlineEditArrow") : tr("swarm.expandInlineEditArrow")
        )
      ),
      h(
        "div",
        { className: "am-ctrl-group" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-action": "approve-proposal",
            disabled,
            onClick: /* @__PURE__ */ __name(() => props.onApprove(member.name, "start"), "onClick")
          },
          tr("swarm.approveStart")
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "park-proposal",
            disabled,
            onClick: /* @__PURE__ */ __name(() => props.onApprove(member.name, "waiting"), "onClick")
          },
          tr("swarm.park")
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "edit-proposal",
            disabled,
            onClick: openEditor
          },
          editing ? tr("common.collapse") : tr("swarm.editInPlace")
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            "data-action": "delete-proposal",
            disabled,
            title: tr("swarm.deleteProposalTitle"),
            onClick: /* @__PURE__ */ __name(() => props.onDelete(member.name), "onClick")
          },
          tr("common.delete")
        )
      ),
      editing ? h(
        "div",
        { className: "am-proposal-editor", "data-role": "proposal-editor" },
        h(
          "div",
          { className: "am-slot-grid" },
          h(
            "label",
            { className: "am-field" },
            tr("swarm.adapter"),
            h(
              "select",
              {
                className: "am-select",
                "data-field": "adapterId",
                value: draft.adapterId,
                onChange: /* @__PURE__ */ __name((event) => update({ adapterId: event.target.value }), "onChange")
              },
              ...adapterOptions(adapters, draft.adapterId).map(
                (entry) => h("option", { key: entry.id, value: entry.id }, displayAdapterName(entry.id, entry.title))
              )
            )
          ),
          h(
            "label",
            { className: "am-field" },
            tr("chat.model"),
            modelOptions.length > 0 ? h(
              "select",
              {
                className: "am-select",
                "data-field": "model",
                value: draft.model,
                onChange: /* @__PURE__ */ __name((event) => update({ model: event.target.value }), "onChange")
              },
              h("option", { value: "" }, tr("swarm.followDefaultModel")),
              ...renderSelectOptions(modelOptions)
            ) : h("input", {
              className: "am-input",
              "data-field": "model",
              value: draft.model,
              placeholder: tr("swarm.followDefaultModelPlaceholder"),
              onChange: /* @__PURE__ */ __name((event) => update({ model: event.target.value }), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.reasoningTier"),
            effortOptions.length > 0 ? h(
              "select",
              {
                className: "am-select",
                "data-field": "reasoningEffort",
                value: draft.reasoningEffort,
                onChange: /* @__PURE__ */ __name((event) => update({ reasoningEffort: event.target.value }), "onChange")
              },
              h("option", { value: "" }, tr("swarm.followDefault")),
              ...effortOptions.map(
                (option) => h(
                  "option",
                  { key: option.id, value: option.id },
                  localizeOption(EFFORT_LABELS, option.id, option.label)
                )
              )
            ) : h("input", {
              className: "am-input",
              "data-field": "reasoningEffort",
              value: draft.reasoningEffort,
              placeholder: tr("swarm.effortPlaceholder"),
              onChange: /* @__PURE__ */ __name((event) => update({ reasoningEffort: event.target.value }), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.permission"),
            h(
              "select",
              {
                className: "am-select",
                "data-field": "permission",
                value: draft.permission,
                onChange: /* @__PURE__ */ __name((event) => update({ permission: event.target.value }), "onChange")
              },
              h("option", { value: "workspace_full" }, tr("common.modeFullAccess")),
              h("option", { value: "read_only" }, tr("common.policyReadOnlyShort"))
            )
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.workspace"),
            h(
              "select",
              {
                className: "am-select",
                "data-field": "workspaceMode",
                value: draft.workspaceMode,
                onChange: /* @__PURE__ */ __name((event) => update({ workspaceMode: event.target.value }), "onChange")
              },
              h("option", { value: "worktree" }, tr("chat.wsIsolatedTitle")),
              h("option", { value: "inherit" }, tr("chat.wsInheritTitle"))
            )
          )
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.taskBrief"),
          h("textarea", {
            className: "am-input am-swarm-goal",
            "data-field": "brief",
            rows: 3,
            value: draft.brief,
            placeholder: tr("swarm.taskBriefPlaceholder"),
            onChange: /* @__PURE__ */ __name((event) => update({ brief: event.target.value }), "onChange")
          })
        ),
        h(
          "div",
          { className: "am-footer-bar" },
          h(
            "span",
            { className: "am-dim" },
            tr("swarm.proposalSaveHint")
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                "data-action": "collapse-proposal",
                onClick: /* @__PURE__ */ __name(() => setEditing(false), "onClick")
              },
              tr("common.cancel")
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                "data-action": "save-proposal",
                disabled: disabled || !draft.brief.trim(),
                onClick: save
              },
              pending === tr("swarm.saveDraftTitle") ? tr("swarm.saving") : tr("swarm.saveChanges")
            )
          )
        )
      ) : null
    );
  }
  __name(SwarmProposalCard, "SwarmProposalCard");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-objective-card.ts
  function stamp(item) {
    const date = new Date(item.updatedAt).toLocaleString(intlLocale(), {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
    return `${item.updatedBy === "user" ? tr("swarm.actorUser") : tr("swarm.roleCoordinator")} · ${date}`;
  }
  __name(stamp, "stamp");
  function SwarmObjectiveCard({ swarm: swarm3, s, goalExpanded, setGoalExpanded }) {
    const { objective, id } = swarm3;
    const { revision, originalGoal, focus, result, locked, history } = objective;
    const goal = swarm3.goal || "";
    const closed = swarm3.status === "closed";
    const editable = !closed && Boolean(s);
    const long = goal.length > 100 || goal.split("\n").length > 3;
    const [panel, setPanel] = React.useState(null);
    const [draft, setDraft] = React.useState(null);
    const [restore, setRestore] = React.useState(null);
    const [pending, setPending] = React.useState(false);
    const [error, setError] = React.useState("");
    function reset(next = null) {
      setPanel(next);
      setDraft(null);
      setRestore(null);
      setError("");
    }
    __name(reset, "reset");
    async function commit(input) {
      if (!s || closed || pending || input.expectedRevision !== revision) return;
      setPending(true);
      setError("");
      try {
        await updateObjective(s, id, input);
        reset();
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setRestore(null);
          await s.refreshSwarms();
          setError(tr("swarm.objectiveConflict"));
        } else {
          setError(describeError(err, tr("swarm.objectiveUpdateFailed")));
        }
      } finally {
        setPending(false);
      }
    }
    __name(commit, "commit");
    function button2(label, onClick, disabled = false, primary = false) {
      return h("button", {
        type: "button",
        className: primary ? "am-btn tiny primary" : "am-btn tiny",
        onClick,
        disabled: pending || disabled
      }, label);
    }
    __name(button2, "button");
    function version2(target, text, label, reason) {
      const confirming = restore?.target === target ? restore : null;
      const stale = Boolean(confirming && confirming.base !== revision);
      return h(
        "div",
        { key: target, className: "am-goal-version" },
        h(
          "div",
          { className: "am-goal-row" },
          h("span", { className: "am-goal-meta" }, label),
          text === goal ? h("span", { className: "am-topo-label" }, tr("swarm.sameAsCurrent")) : null
        ),
        h("div", { className: "am-goal-copy" }, text),
        reason ? h("div", { className: "am-goal-meta" }, tr("swarm.reasonLabel", { reason })) : null,
        editable && text !== goal ? h(
          "div",
          { className: "am-goal-row" },
          confirming ? h("span", null, stale ? tr("swarm.versionChangedPickAgain") : tr("swarm.restoreCreatesVersion")) : null,
          confirming ? button2(tr("common.cancel"), () => setRestore(null)) : null,
          confirming ? button2(tr("swarm.confirmRestore"), () => commit({ expectedRevision: confirming.base, restoreRevision: target }), stale, true) : button2(target ? tr("swarm.restoreThisVersion") : tr("swarm.restoreOriginalRequest"), () => setRestore({ target, base: revision }))
        ) : null
      );
    }
    __name(version2, "version");
    function editor(edit) {
      const stale = edit.expectedRevision !== revision;
      const value = edit.goal.trim();
      const reason = edit.reason.trim();
      const invalid = !value || value === goal || value.length > 300 || !reason || reason.length > 300;
      return h(
        "div",
        { className: "am-goal-editor" },
        stale && !error ? h(
          "div",
          { role: "alert", className: "am-goal-warning" },
          tr("swarm.objectiveEditedMeanwhile")
        ) : null,
        h(
          "label",
          { className: "am-field" },
          tr("swarm.objectiveCounter", { length: value.length }),
          h("textarea", {
            className: "am-input",
            rows: 4,
            value: edit.goal,
            disabled: pending,
            onChange: /* @__PURE__ */ __name((e) => setDraft({ ...edit, goal: e.target.value }), "onChange")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.changeReasonRequired"),
          h("input", {
            className: "am-input",
            value: edit.reason,
            maxLength: 300,
            disabled: pending,
            onChange: /* @__PURE__ */ __name((e) => setDraft({ ...edit, reason: e.target.value }), "onChange")
          })
        ),
        h(
          "label",
          { className: "am-goal-row" },
          h("input", {
            type: "checkbox",
            checked: edit.locked,
            disabled: pending,
            onChange: /* @__PURE__ */ __name((e) => setDraft({ ...edit, locked: e.target.checked }), "onChange")
          }),
          tr("swarm.lockObjectiveHint")
        ),
        h(
          "div",
          { className: "am-goal-row" },
          button2(tr("common.cancel"), () => reset()),
          stale ? button2(tr("swarm.reviewedContinueEditing"), () => {
            setError("");
            setDraft({ ...edit, expectedRevision: revision });
          }) : button2(tr("swarm.saveObjective"), () => commit({
            expectedRevision: edit.expectedRevision,
            goal: value,
            reason,
            locked: edit.locked
          }), invalid, true)
        )
      );
    }
    __name(editor, "editor");
    return h(
      "div",
      { className: "am-topo-section am-goal", "data-role": "swarm-objective" },
      h(
        "div",
        { className: "am-goal-row" },
        h("span", { className: "am-topo-label" }, tr("swarm.objectiveHeader")),
        h(
          "span",
          { className: "am-topo-chip", "data-tone": locked ? "warn" : "" },
          closed ? tr("common.statusClosed") : locked ? tr("swarm.objectiveLocked") : revision ? tr("swarm.objectiveAutoMaintained") : tr("swarm.originalRequest")
        ),
        long ? button2(goalExpanded ? tr("common.collapse") : tr("common.expand"), () => setGoalExpanded((v) => !v)) : null
      ),
      h("div", { className: "am-topo-goal-text", "data-clamped": String(long && !goalExpanded) }, goal || tr("swarm.noObjective")),
      focus ? h(
        "div",
        { className: "am-goal-focus" },
        h("strong", null, closed ? tr("swarm.lastFocus") : tr("swarm.currentFocus")),
        focus
      ) : null,
      result ? h("div", { className: "am-goal-result" }, h("strong", null, tr("swarm.deliverySummary")), result) : null,
      h(
        "div",
        { className: "am-goal-row" },
        h(
          "span",
          { className: "am-goal-meta", title: objective.updatedAt },
          revision ? `${stamp(objective)} · v${revision}` : closed ? tr("swarm.objectiveUnchanged") : tr("swarm.waitingCoordinatorUpdate")
        ),
        !draft || !editable ? h(
          "div",
          { className: "am-goal-row" },
          originalGoal ? button2(
            panel === "original" ? tr("swarm.collapseRaw") : tr("swarm.originalRequest"),
            () => reset(panel === "original" ? null : "original")
          ) : null,
          button2(panel === "history" ? tr("swarm.collapseHistory") : tr("swarm.history"), () => reset(panel === "history" ? null : "history")),
          editable ? button2(tr("common.edit"), () => {
            reset();
            setDraft({ expectedRevision: revision, goal, reason: "", locked: true });
          }) : null,
          editable ? button2(locked ? tr("swarm.unlock") : tr("swarm.lock"), () => commit({ expectedRevision: revision, locked: !locked })) : null
        ) : null
      ),
      pending ? h("span", { role: "status" }, tr("swarm.savingEllipsis")) : null,
      error ? h("div", { role: "alert", className: "am-goal-warning" }, error) : null,
      draft && editable ? editor(draft) : null,
      panel ? h(
        "div",
        { className: "am-goal-versions" },
        panel === "history" && !history.length ? h("div", null, tr("swarm.noObjectiveChanges")) : null,
        ...panel === "history" ? [...history].reverse().map(
          (item) => version2(item.revision, item.goal, `v${item.revision} · ${stamp(item)}`, item.reason)
        ) : [],
        originalGoal ? version2(0, originalGoal, tr("swarm.originalRequestByUser")) : null
      ) : null
    );
  }
  __name(SwarmObjectiveCard, "SwarmObjectiveCard");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-recovered.ts
  function SwarmRecoveredList(props) {
    const items = props.recovered || [];
    if (items.length === 0) return null;
    const busy = props.pending === tr("swarm.restoreToGraph");
    return h(
      "div",
      { className: "am-proposal-panel", "data-role": "recovered-swarms" },
      h(
        "div",
        { className: "am-proposal-head" },
        h("span", { className: "am-topo-label" }, tr("swarm.interruptedSwarms", { count: items.length })),
        h("span", { className: "am-dim" }, tr("swarm.interruptedHint"))
      ),
      ...items.map(
        (view) => h(
          "div",
          {
            key: view.swarmId,
            className: "am-recovered-card",
            "data-swarm-id": view.swarmId
          },
          h(
            "div",
            { className: "am-row-title", style: { flexWrap: "wrap" } },
            shorten(view.title || view.goal || view.swarmId, 40),
            h(StatusPill, { status: view.status, tone: "warn", label: tr("swarm.interruptedPill") }),
            h(
              "span",
              { className: "am-dim" },
              tr("swarm.interruptedMeta", { members: view.memberCount, seq: view.boardHeadSeq, status: view.status })
            )
          ),
          view.goal ? h("div", { className: "am-proposal-brief" }, shorten(view.goal, 200)) : null,
          h(
            "div",
            { className: "am-row-hint" },
            tr("swarm.interruptedAt", { time: view.updatedAt, id: view.swarmId, file: view.filePath })
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                "data-action": "resume-recovered",
                disabled: busy,
                title: tr("swarm.restoreTitle"),
                onClick: /* @__PURE__ */ __name(() => props.onResume(view), "onClick")
              },
              busy ? tr("swarm.restoring") : tr("swarm.restoreToGraph")
            )
          )
        )
      )
    );
  }
  __name(SwarmRecoveredList, "SwarmRecoveredList");
  function SwarmWorktreeHealthRows(props) {
    const entries = Object.entries(props.health || {}).filter(([, health]) => health.state !== "ok");
    if (entries.length === 0) return null;
    return h(
      "div",
      { "data-role": "worktree-health", style: { display: "flex", flexDirection: "column", gap: "4px" } },
      ...entries.map(
        ([name, health]) => h(
          "div",
          {
            key: name,
            className: "am-notice-row",
            "data-severity": "warning",
            "data-member": name,
            "data-health": health.state
          },
          tr("swarm.worktreeHealth", {
            name,
            problem: health.state === "missing" ? tr("swarm.worktreeMissing") : tr("swarm.worktreeInvalid"),
            detail: health.message || tr("swarm.worktreeNoDiagnosis")
          })
        )
      )
    );
  }
  __name(SwarmWorktreeHealthRows, "SwarmWorktreeHealthRows");
  function SwarmColdResumeNotice(props) {
    if (!props.coldResume) return null;
    return h(
      "div",
      { className: "am-notice-row", "data-severity": "info", "data-role": "cold-resume" },
      tr("swarm.coldResumed", { count: props.coldResume.archivedSessions })
    );
  }
  __name(SwarmColdResumeNotice, "SwarmColdResumeNotice");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-graph-tab.ts
  function renderQuickAddDrawer(qa) {
    const disabled = Boolean(qa.pending);
    const modelOptions = qa.caps.models?.options || [];
    const effortOptions = qa.caps.efforts?.options || [];
    return h(
      "div",
      { className: "am-graph-drawer", "data-role": "quick-add-child" },
      h(
        "div",
        { className: "am-graph-drawer-head" },
        h("span", { className: "am-topo-label" }, tr("swarm.addChildHeader", { parent: qa.parent })),
        h(
          "button",
          { type: "button", className: "am-btn tiny", onClick: qa.onClose },
          tr("common.cancel")
        )
      ),
      h(
        "div",
        { className: "am-slot-grid" },
        h(
          "label",
          { className: "am-field" },
          tr("settings.tabAgents"),
          h(
            "select",
            {
              className: "am-select",
              value: qa.adapterId,
              onChange: /* @__PURE__ */ __name((e) => qa.setAdapterId(e.target.value), "onChange")
            },
            ...qa.readyAdapters.map(
              (adapter) => h("option", { key: adapter.id, value: adapter.id }, displayAdapterName(adapter.id, adapter.title))
            )
          )
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.memberNameOptional"),
          h("input", {
            className: "am-input",
            value: qa.name,
            placeholder: tr("swarm.autoNamePlaceholder"),
            onChange: /* @__PURE__ */ __name((e) => qa.setName(e.target.value), "onChange")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          tr("chat.model"),
          modelOptions.length > 0 ? h(
            "select",
            {
              className: "am-select",
              value: qa.model,
              onChange: /* @__PURE__ */ __name((e) => qa.setModel(e.target.value), "onChange")
            },
            h("option", { value: "" }, tr("swarm.followDefault")),
            ...renderSelectOptions(modelOptions)
          ) : h("input", {
            className: "am-input",
            value: qa.model,
            placeholder: tr("swarm.followDefault"),
            onChange: /* @__PURE__ */ __name((e) => qa.setModel(e.target.value), "onChange")
          })
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.permissionWorkspace"),
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "select",
              {
                className: "am-select",
                value: qa.permission,
                onChange: /* @__PURE__ */ __name((e) => qa.setPermission(e.target.value), "onChange")
              },
              h("option", { value: "workspace_full" }, tr("swarm.readWrite")),
              h("option", { value: "read_only" }, tr("common.policyReadOnlyShort"))
            ),
            h(
              "select",
              {
                className: "am-select",
                value: qa.workspaceMode,
                onChange: /* @__PURE__ */ __name((e) => qa.setWorkspaceMode(e.target.value), "onChange")
              },
              h("option", { value: "worktree" }, tr("chat.wsIsolatedTitle")),
              h("option", { value: "inherit" }, tr("chat.wsInheritTitle"))
            )
          )
        )
      ),
      effortOptions.length > 0 ? h(
        "label",
        { className: "am-field" },
        tr("swarm.reasoningTier"),
        h(
          "select",
          {
            className: "am-select",
            value: qa.effort,
            onChange: /* @__PURE__ */ __name((e) => qa.setEffort(e.target.value), "onChange")
          },
          h("option", { value: "" }, tr("swarm.followDefault")),
          ...effortOptions.map(
            (opt) => h(
              "option",
              { key: opt.id, value: opt.id },
              localizeOption(EFFORT_LABELS, opt.id, opt.label)
            )
          )
        )
      ) : null,
      h("textarea", {
        className: "am-input am-swarm-goal",
        rows: 2,
        value: qa.brief,
        placeholder: tr("swarm.childBriefPlaceholder", { parent: qa.parent }),
        onChange: /* @__PURE__ */ __name((e) => qa.setBrief(e.target.value), "onChange")
      }),
      h(
        "div",
        { className: "am-ctrl-group" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-action": "submit-quick-child",
            disabled: disabled || !qa.brief.trim() || !qa.adapterId,
            onClick: qa.onSubmit
          },
          qa.pending === tr("swarm.dispatchMember") ? tr("swarm.creating") : tr("swarm.createChild")
        )
      )
    );
  }
  __name(renderQuickAddDrawer, "renderQuickAddDrawer");
  function SwarmGraphTab(props) {
    const {
      swarm: swarm3,
      detail,
      orderedMembers,
      inspectedMember,
      goalExpanded,
      setGoalExpanded,
      diffState,
      setDiffState,
      inspectMember,
      proposals,
      coldResumeEnabled,
      editingProposalName,
      onEditProposal,
      quickAdd,
      onConfirmMerge,
      onPause,
      onResume,
      onAddChild,
      onDiffMerge,
      onOpenDiff,
      onRollover,
      onRetire,
      replaySeq = null,
      onExitReplay,
      idleFoldExpanded,
      onToggleIdleFold
    } = props;
    const [mergeConfirming, setMergeConfirming] = React.useState(false);
    const proposedMembers = proposals.proposedMembers;
    const parkedMembers = proposals.parkedMembers;
    const focusedProposal = proposedMembers.find((member) => member.name === editingProposalName) || proposedMembers[0] || null;
    const charterText = String(swarm3.charter || "").trim();
    const joinGroups = detail.joinGroups || [];
    const pausedEdges = (detail.edges || []).filter((e) => e.paused).length;
    const workingCount = orderedMembers.filter((m) => m.state === "working").length;
    const waitingCount = orderedMembers.filter((m) => m.state === "waiting").length;
    const activeCount = orderedMembers.filter((m) => m.state !== "killed").length;
    const boardCount = (detail.board || []).length;
    const headSeq = swarm3.boardHeadSeq || boardCount;
    const handleSelectGraphNode = /* @__PURE__ */ __name((name) => {
      const member = orderedMembers.find((entry) => entry.name === name);
      if (member?.state === "proposed") {
        onEditProposal?.(name);
        return;
      }
      inspectMember(name, "graph");
    }, "handleSelectGraphNode");
    return h(
      "div",
      { className: "am-dock-body" },
      h(SwarmColdResumeNotice, { coldResume: detail.coldResume }),
      h(SwarmWorktreeHealthRows, { health: detail.worktreeHealth }),
      replaySeq !== null ? h(
        "div",
        { className: "am-replay-banner", "data-role": "replay-banner" },
        h("span", null, tr("swarm.replayViewAt", { seq: replaySeq })),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "exit-replay",
            onClick: /* @__PURE__ */ __name(() => onExitReplay?.(), "onClick")
          },
          tr("swarm.backToLive")
        )
      ) : null,
      diffState.text ? h(
        "div",
        { className: "am-graph-drawer am-diff-drawer", "data-role": "diff-drawer" },
        h(
          "div",
          { className: "am-graph-drawer-head" },
          h("span", { className: "am-topo-label" }, tr("swarm.diffAndMergeTitle", { member: diffState.member })),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              onClick: /* @__PURE__ */ __name(() => {
                setMergeConfirming(false);
                setDiffState({ member: "", text: "" });
              }, "onClick")
            },
            tr("common.collapse")
          )
        ),
        diffState.precheckVerdict ? h(
          "div",
          {
            className: "am-notice-row",
            "data-severity": diffState.precheckOk ? "info" : "warning"
          },
          diffState.precheckVerdict
        ) : null,
        h("pre", { className: "am-diff-box" }, diffState.text),
        diffState.precheckOk && diffState.sessionId && !diffState.merged && onConfirmMerge ? h(
          "div",
          { className: "am-ctrl-group", "data-role": "merge-confirm-bar" },
          !mergeConfirming ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny primary",
              "data-action": "request-merge",
              disabled: Boolean(props.pending),
              onClick: /* @__PURE__ */ __name(() => setMergeConfirming(true), "onClick")
            },
            tr("swarm.confirmMergeBack")
          ) : h(
            React.Fragment,
            null,
            h("span", { className: "am-notice" }, tr("swarm.mergeBackQuestion", { member: diffState.member })),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                "data-action": "execute-merge",
                disabled: Boolean(props.pending),
                onClick: /* @__PURE__ */ __name(() => {
                  setMergeConfirming(false);
                  onConfirmMerge(diffState.member, diffState.sessionId);
                }, "onClick")
              },
              props.pending === tr("swarm.mergeWorktree") ? tr("swarm.merging") : tr("swarm.runMerge")
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                onClick: /* @__PURE__ */ __name(() => setMergeConfirming(false), "onClick")
              },
              tr("common.cancel")
            )
          )
        ) : null
      ) : null,
      h(
        "div",
        { className: "am-topo-overview" },
        h(SwarmObjectiveCard, { key: swarm3.id, swarm: swarm3, s: props.s, goalExpanded, setGoalExpanded }),
        charterText ? h(
          "div",
          { className: "am-topo-section" },
          h("span", { className: "am-topo-label" }, tr("swarm.charterHeader")),
          h("div", { className: "am-topo-charter-text" }, charterText)
        ) : null,
        h(
          "div",
          { className: "am-topo-chips" },
          h(
            "span",
            {
              className: "am-topo-chip",
              "data-tone": workingCount > 0 ? "warn" : "ok"
            },
            workingCount > 0 ? tr("swarm.workingWaiting", { working: workingCount, waiting: waitingCount }) : tr("swarm.activeMembers", { active: activeCount, total: orderedMembers.length })
          ),
          h("span", { className: "am-topo-chip" }, tr("swarm.messageSeq", { seq: headSeq })),
          ...joinGroups.map(
            (group) => h(
              "span",
              {
                key: group.id,
                className: "am-topo-chip",
                "data-tone": "warn",
                title: tr("swarm.joinWaitingTitle", { members: (group.pendingMembers || []).join(", ") || tr("swarm.joinWaitingNone") })
              },
              tr("swarm.joinChip", { id: shorten(group.id, 16), remaining: (group.pendingMembers || []).length })
            )
          ),
          pausedEdges > 0 ? h(
            "span",
            { className: "am-topo-chip", "data-tone": "danger" },
            tr("swarm.pausedEdges", { count: pausedEdges })
          ) : null,
          swarm3.attentionReason ? h(
            "span",
            { className: "am-topo-chip", "data-tone": "danger" },
            tr("swarm.attentionChip", { reason: swarm3.attentionReason })
          ) : null,
          h(
            "span",
            {
              className: "am-topo-chip",
              "data-role": "autonomy-chip",
              "data-tone": proposals.autonomyMode === "autonomous" ? "ok" : "warn",
              title: tr("swarm.autonomyChipTitle")
            },
            tr("swarm.autonomyChip", { label: autonomyLabel(proposals.autonomyMode) })
          )
        )
      ),
      proposedMembers.length > 0 ? h(
        "div",
        { className: "am-proposal-panel", "data-role": "proposals" },
        h(
          "div",
          { className: "am-proposal-head" },
          h(
            "span",
            { className: "am-topo-label" },
            tr("swarm.proposedCount", {
              count: proposedMembers.length,
              parked: parkedMembers.length > 0 ? tr("swarm.parkedSuffix", { count: parkedMembers.length }) : ""
            })
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                disabled: Boolean(proposals.pending),
                onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "start"), "onClick")
              },
              proposals.pending === tr("swarm.approveAndStart") ? tr("swarm.startingEllipsis") : tr("swarm.approveAndStart")
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                disabled: Boolean(proposals.pending),
                onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "waiting"), "onClick")
              },
              tr("swarm.createParkedOnly")
            ),
            h(
              "button",
              {
                type: "button",
                className: "am-btn tiny danger",
                disabled: Boolean(proposals.pending),
                onClick: /* @__PURE__ */ __name(() => proposals.discard(void 0), "onClick")
              },
              tr("swarm.rejectWithFeedback")
            )
          )
        ),
        h("input", {
          className: "am-input",
          "data-role": "proposal-feedback",
          value: proposals.feedback,
          placeholder: tr("swarm.rejectFeedbackPlaceholder"),
          onChange: /* @__PURE__ */ __name((event) => proposals.setFeedback(event.target.value), "onChange")
        })
      ) : null,
      h(
        "div",
        { className: "am-swarm-card am-workgraph-card" },
        h(getSwarmTopology(), {
          id: `dock-${swarm3.id}`,
          members: detail.members || [],
          edges: directedEdges(detail),
          detail,
          s: props.s ?? null,
          pending: props.pending ?? proposals.pending,
          coldResumeEnabled: Boolean(coldResumeEnabled),
          selectedName: editingProposalName || inspectedMember?.name || "",
          onSelectMember: handleSelectGraphNode,
          onInspectActivity: /* @__PURE__ */ __name((name) => inspectMember(name, "activity"), "onInspectActivity"),
          ...onPause ? { onPause } : {},
          ...onResume ? { onResume } : {},
          ...onAddChild ? { onAddChild } : {},
          ...onDiffMerge ? { onDiffMerge } : {},
          ...onOpenDiff ? { onOpenDiff } : {},
          ...onRollover ? { onRollover } : {},
          ...onRetire ? { onRetire } : {},
          onApproveProposal: /* @__PURE__ */ __name((name, mode) => proposals.approve([name], mode), "onApproveProposal"),
          onEditProposal: /* @__PURE__ */ __name((name) => onEditProposal?.(name), "onEditProposal"),
          onDeleteProposal: /* @__PURE__ */ __name((name) => proposals.deleteProposal(name), "onDeleteProposal"),
          onStartParked: /* @__PURE__ */ __name((name) => proposals.startParked(name), "onStartParked"),
          ...idleFoldExpanded !== void 0 ? { idleFoldExpanded } : {},
          ...onToggleIdleFold ? { onToggleIdleFold } : {}
        }),
        h(
          "div",
          { className: "am-notice", style: { textAlign: "center" } },
          tr("swarm.graphHint")
        )
      ),
      quickAdd?.open ? renderQuickAddDrawer(quickAdd) : null,
      focusedProposal ? h(
        "div",
        { className: "am-graph-drawer", "data-role": "proposal-inspector" },
        h(
          "div",
          { className: "am-graph-drawer-head" },
          h(
            "span",
            { className: "am-topo-label" },
            tr("swarm.proposalEditHeader", { name: focusedProposal.name })
          )
        ),
        h(SwarmProposalCard, {
          key: focusedProposal.name,
          member: focusedProposal,
          adapters: proposals.proposalAdapters,
          pending: proposals.pending,
          onSave: proposals.updateProposal,
          onDelete: proposals.deleteProposal,
          onApprove: /* @__PURE__ */ __name((name, mode) => proposals.approve([name], mode), "onApprove")
        })
      ) : null,
      parkedMembers.length > 0 ? h(
        "div",
        { className: "am-graph-drawer", "data-role": "parked-strip" },
        h("span", { className: "am-topo-label" }, tr("swarm.approvedParkedCount", { count: parkedMembers.length })),
        ...parkedMembers.map(
          (member) => h(
            "div",
            { key: member.name, className: "am-proposal-card", "data-parked": "true" },
            h(
              "div",
              { className: "am-row-title" },
              `@${member.name}`,
              h(StatusPill, { status: "waiting" }),
              h("span", { className: "am-dim" }, tr("swarm.approvedParked"))
            ),
            h(
              "div",
              { className: "am-ctrl-group" },
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny primary",
                  disabled: Boolean(proposals.pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.startParked(member.name), "onClick")
                },
                tr("swarm.start")
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny danger",
                  disabled: Boolean(proposals.pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.discard([member.name]), "onClick")
                },
                tr("swarm.reject")
              )
            )
          )
        )
      ) : null
    );
  }
  __name(SwarmGraphTab, "SwarmGraphTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/attention-inbox.ts
  var KIND_ORDER = [
    "permission",
    "blocker",
    "proposal",
    "deliverable"
  ];
  var INBOX_KIND_LABELS = {
    get permission() {
      return tr("swarm.inboxKindPermission");
    },
    get blocker() {
      return tr("swarm.inboxKindBlocker");
    },
    get proposal() {
      return tr("swarm.inboxKindProposal");
    },
    get deliverable() {
      return tr("swarm.inboxKindDeliverable");
    }
  };
  var KIND_TONES = {
    permission: "err",
    blocker: "warn",
    proposal: "warn",
    deliverable: "ok"
  };
  function actionTone(action) {
    if (action.kind === "approval") return action.tone;
    if (action.kind === "approval_cancel") return "deny";
    return "other";
  }
  __name(actionTone, "actionTone");
  function actionClass(action) {
    const tone = actionTone(action);
    if (tone === "allow") return "am-btn tiny primary";
    if (tone === "deny") return "am-btn tiny danger";
    return "am-btn tiny";
  }
  __name(actionClass, "actionClass");
  function countOf(counts, kind) {
    return counts ? counts[kind] : 0;
  }
  __name(countOf, "countOf");
  function itemTime(createdAt) {
    return shorten(String(createdAt || "").replace("T", " ").replace(/\.[0-9]+Z$/, ""), 19);
  }
  __name(itemTime, "itemTime");
  function renderInboxItem(item, props) {
    const vendor = item.adapterId ? displayAdapterName(item.adapterId) : tr("swarm.inboxHost");
    const requestedBy = item.requestedBy || item.memberName;
    return h(
      "div",
      { key: item.id, className: "am-inbox-item", "data-kind": item.kind, "data-id": item.id },
      h(
        "div",
        { className: "am-inbox-item-head" },
        item.memberName ? h(AgentFace, { adapterId: item.adapterId || "", size: 16 }) : h("span", { className: "am-inbox-host-dot" }),
        h(
          "span",
          { className: "am-inbox-subject" },
          item.memberName ? "@" + item.memberName : tr("swarm.inboxHost")
        ),
        h("span", { className: "am-inbox-vendor" }, vendor),
        h(
          "span",
          { className: "am-inbox-kind", "data-kind": item.kind, "data-tone": KIND_TONES[item.kind] },
          INBOX_KIND_LABELS[item.kind]
        ),
        requestedBy && requestedBy !== item.memberName ? h("span", { className: "am-inbox-requester" }, tr("swarm.inboxRequestedBy") + requestedBy) : null,
        h("span", { className: "am-inbox-time" }, itemTime(item.createdAt))
      ),
      h("div", { className: "am-inbox-item-title" }, item.title),
      h("div", { className: "am-inbox-item-summary", title: item.summary }, item.summary),
      h(
        "div",
        { className: "am-inbox-actions" },
        ...item.actions.map(
          (action, index) => h(
            "button",
            {
              key: item.id + ":" + action.kind + ":" + String(index),
              type: "button",
              className: actionClass(action),
              "data-action": action.kind,
              "data-tone": actionTone(action),
              disabled: Boolean(props.pending),
              title: action.label,
              onClick: /* @__PURE__ */ __name(() => props.onAction(item, action), "onClick")
            },
            action.label
          )
        )
      )
    );
  }
  __name(renderInboxItem, "renderInboxItem");
  function AttentionInbox(props) {
    const [manualOpen, setManualOpen] = React.useState(null);
    const inbox = props.inbox;
    const counts = inbox?.counts;
    const total = counts ? counts.total : 0;
    const open = manualOpen !== null ? manualOpen : total > 0;
    return h(
      "div",
      {
        className: "am-inbox",
        "data-role": "attention-inbox",
        "data-open": String(open),
        "data-empty": String(total === 0)
      },
      h(
        "div",
        { className: "am-inbox-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-inbox-toggle",
            "data-role": "inbox-toggle",
            "aria-expanded": String(open),
            title: open ? tr("swarm.inboxCollapseDrawer") : tr("swarm.inboxExpandDrawer"),
            onClick: /* @__PURE__ */ __name(() => setManualOpen(!open), "onClick")
          },
          h(
            "span",
            { className: "am-inbox-badge", "data-empty": String(total === 0) },
            String(total)
          ),
          h("span", { className: "am-inbox-title" }, total > 0 ? tr("swarm.inboxNeedsYou") : tr("swarm.inboxTitle")),
          ...KIND_ORDER.map(
            (kind) => h(
              "span",
              {
                key: kind,
                className: "am-inbox-chip",
                "data-kind": kind,
                "data-count": String(countOf(counts, kind)),
                "data-empty": String(countOf(counts, kind) === 0)
              },
              INBOX_KIND_LABELS[kind] + " " + String(countOf(counts, kind))
            )
          )
        ),
        h("span", { className: "am-inbox-hint" }, open ? tr("common.collapse") : total > 0 ? tr("swarm.inboxExpand") : tr("common.statusIdle"))
      ),
      h(
        "div",
        { className: "am-inbox-drawer", "data-role": "inbox-drawer" },
        total === 0 ? h(
          "div",
          { className: "am-inbox-empty" },
          tr("swarm.inboxEmpty")
        ) : null,
        ...inbox ? inbox.items.map((item) => renderInboxItem(item, props)) : []
      )
    );
  }
  __name(AttentionInbox, "AttentionInbox");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-workbench.ts
  function isReadOnlySwarmStep(label) {
    return label === tr("swarm.stepReadDiff") || label === tr("swarm.stepSafetyCheck");
  }
  __name(isReadOnlySwarmStep, "isReadOnlySwarmStep");
  function buildSpawnPayload(input) {
    return {
      adapterId: input.adapterId,
      brief: input.brief,
      spawnedBy: input.parent || SWARM_COORDINATOR,
      ...input.name?.trim() ? { name: input.name.trim() } : {},
      ...input.model ? { model: input.model } : {},
      ...input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {},
      permission: input.permission,
      workspaceMode: input.workspaceMode
    };
  }
  __name(buildSpawnPayload, "buildSpawnPayload");
  function memberFromResponse(value) {
    if (!value || typeof value !== "object") return null;
    const candidate = value;
    if (typeof candidate.name !== "string" || typeof candidate.state !== "string") return null;
    return value;
  }
  __name(memberFromResponse, "memberFromResponse");
  function SwarmWorkbench(props) {
    const s = useMeshStore();
    const full = props.variant === "full";
    const dshSessionId = props.sessionId || s.splitSessionId || String(getSessionsService()?.list?.getSnapshot?.()?.current || "");
    const [boardFilter, setBoardFilter] = React.useState("all");
    const [boardMember, setBoardMember] = React.useState("");
    const [boardQuery, setBoardQuery] = React.useState("");
    const [postText, setPostText] = React.useState("");
    const [postTarget, setPostTarget] = React.useState(SWARM_COORDINATOR);
    const [pending, setPending] = React.useState("");
    const [historyProject, setHistoryProject] = React.useState(null);
    const [diffState, setDiffState] = React.useState({ member: "", text: "" });
    const [editingProposalName, setEditingProposalName] = React.useState(null);
    const [addOpen, setAddOpen] = React.useState(false);
    const [newAdapterId, setNewAdapterId] = React.useState("");
    const [newName, setNewName] = React.useState("");
    const [newModel, setNewModel] = React.useState("");
    const [newEffort, setNewEffort] = React.useState("");
    const [newPerm, setNewPerm] = React.useState("workspace_full");
    const [newWs, setNewWs] = React.useState("worktree");
    const [newBrief, setNewBrief] = React.useState("");
    const [newParent, setNewParent] = React.useState(SWARM_COORDINATOR);
    const [goalExpanded, setGoalExpanded] = React.useState(false);
    const [proposalFeedback, setProposalFeedback] = React.useState("");
    const [replaySeq, setReplaySeq] = React.useState(null);
    const [idleFoldExpanded, setIdleFoldExpanded] = React.useState(false);
    React.useEffect(() => {
      void s.refreshSwarms();
      void s.refreshInbox();
    }, []);
    const sessionSwarm = dshSessionId ? s.findSwarmForSession(dshSessionId) : null;
    React.useEffect(() => {
      if (!full && sessionSwarm && s.rightSwarmId !== sessionSwarm.swarm.id) {
        s.setRightPaneState({ swarmId: sessionSwarm.swarm.id });
      }
    }, [full, dshSessionId, sessionSwarm?.swarm?.id]);
    const detail = s.swarms.find((entry) => entry.swarm.id === s.rightSwarmId) || sessionSwarm || s.swarms[0] || null;
    React.useEffect(() => {
      setReplaySeq(null);
      setIdleFoldExpanded(false);
    }, [detail?.swarm?.id]);
    const allBoardPosts = detail?.board || [];
    const activeDetail = detail && replaySeq !== null ? { ...detail, board: allBoardPosts.filter((post) => post.seq <= replaySeq) } : detail;
    const tab = s.rightSwarmTab || "graph";
    const setTab = /* @__PURE__ */ __name((nextTab) => s.setRightPaneState({ tab: nextTab }), "setTab");
    const orderedMembers = detail ? sortMembersTree(detail.members || []) : [];
    const focusMemberName = dshSessionId ? s.focusedMemberName(dshSessionId) : "";
    const focusMember = focusMemberName ? orderedMembers.find((member) => member.name === focusMemberName) || null : null;
    const focusDrivesHighlight = Boolean(focusMember && focusMember.role !== "coordinator");
    const inspectedMember = (focusDrivesHighlight ? focusMember : orderedMembers.find((m) => m.name === s.rightInspectMember) || focusMember) || orderedMembers.find((m) => m.state === "working") || orderedMembers[0] || null;
    React.useEffect(() => {
      if (historyProject === null && tab === "activity" && inspectedMember?.sessionId) {
        void s.loadSessionHistory(inspectedMember.sessionId);
      }
    }, [historyProject, tab, inspectedMember?.sessionId]);
    const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
    const effectiveAddAdapterId = newAdapterId || readyAdapters[0]?.id || "";
    const addAdapter = readyAdapters.find((a) => a.id === effectiveAddAdapterId) || null;
    const addCaps = extractCaps(addAdapter, null);
    React.useEffect(() => {
      if (historyProject === null && addOpen && effectiveAddAdapterId) s.ensureProbed(effectiveAddAdapterId);
    }, [historyProject, addOpen, effectiveAddAdapterId]);
    const run = /* @__PURE__ */ __name(async (label, action) => {
      if (pending) return;
      setPending(label);
      try {
        await action();
        s.clearErrors(label);
      } catch (error) {
        s.reportServerError(label, error, isReadOnlySwarmStep(label) ? { retry: /* @__PURE__ */ __name(() => run(label, action), "retry") } : {});
      } finally {
        setPending("");
      }
    }, "run");
    const recovered = s.recovered || [];
    const resumeRecovered = /* @__PURE__ */ __name((view) => {
      void run(tr("swarm.restoreToGraph"), async () => {
        await s.resumeRecoveredSwarm(view.swarmId);
      });
    }, "resumeRecovered");
    const inspectMember = /* @__PURE__ */ __name((memberName, nextTab = "activity") => {
      if (dshSessionId) s.focusSwarmMember(dshSessionId, memberName);
      s.setRightPaneState({ tab: nextTab, memberName });
      const target = orderedMembers.find((m) => m.name === memberName);
      if (target?.sessionId) void s.loadSessionHistory(target.sessionId);
    }, "inspectMember");
    const openMemberBoard = /* @__PURE__ */ __name((memberName) => {
      setBoardMember(memberName);
      setTab("board");
    }, "openMemberBoard");
    const openMemberDiff = /* @__PURE__ */ __name((member) => {
      const memberSessionId = member.sessionId;
      if (!memberSessionId) return;
      void run(tr("swarm.stepReadDiff"), async () => {
        const text = await loadSessionDiff(memberSessionId);
        setDiffState({ member: member.name, sessionId: memberSessionId, text });
      });
    }, "openMemberDiff");
    const openMemberDiffMerge = /* @__PURE__ */ __name((member) => {
      const memberSessionId = member.sessionId;
      if (!memberSessionId) return;
      void run(tr("swarm.stepSafetyCheck"), async () => {
        const text = await loadSessionDiff(memberSessionId);
        let verdict = tr("swarm.precheckNotRun");
        let precheckOk = false;
        try {
          const result = await mergeSession(memberSessionId, { dryRun: true });
          verdict = describeMerge(result, true);
          precheckOk = Boolean(
            result.ok && !(Array.isArray(result.conflicts) && result.conflicts.length > 0)
          );
        } catch (error) {
          verdict = describeError(error, tr("swarm.precheckFailed"));
        }
        setDiffState({
          member: member.name,
          sessionId: memberSessionId,
          text: `${verdict}

${text}`,
          precheckOk,
          precheckVerdict: verdict,
          merged: false
        });
      });
    }, "openMemberDiffMerge");
    const confirmMemberMerge = /* @__PURE__ */ __name((memberName, memberSessionId) => {
      void run(tr("swarm.mergeWorktree"), async () => {
        const result = await mergeSession(memberSessionId, { dryRun: false });
        const verdict = describeMerge(result, false);
        const merged = Boolean(result.merged || result.ok);
        setDiffState((prev) => ({
          ...prev,
          member: memberName,
          sessionId: memberSessionId,
          precheckOk: false,
          precheckVerdict: verdict,
          merged
        }));
        await s.refreshSwarms();
        await s.refreshInbox();
      });
    }, "confirmMemberMerge");
    const inboxMember = /* @__PURE__ */ __name((item) => {
      if (!item.swarmId || !item.memberName) return null;
      const entry = s.swarms.find((candidate) => candidate.swarm.id === item.swarmId);
      return entry?.members.find((member) => member.name === item.memberName) ?? null;
    }, "inboxMember");
    const focusInboxMember = /* @__PURE__ */ __name((memberName) => {
      if (dshSessionId && memberName) s.focusSwarmMember(dshSessionId, memberName);
    }, "focusInboxMember");
    const locateInboxItem = /* @__PURE__ */ __name((item) => {
      const member = inboxMember(item);
      focusInboxMember(item.memberName);
      s.setRightPaneState({
        ...item.swarmId ? { swarmId: item.swarmId } : {},
        memberName: item.memberName,
        tab: full && member?.sessionId ? "activity" : "graph"
      });
      if (member?.sessionId) void s.loadSessionHistory(member.sessionId);
    }, "locateInboxItem");
    const runInboxAction = /* @__PURE__ */ __name((item, action) => {
      if (action.kind === "locate") {
        locateInboxItem(item);
        return;
      }
      if (action.kind === "approval" || action.kind === "approval_cancel") {
        void run(tr("swarm.stepApprovePermission"), async () => {
          await decideApproval(
            action.approvalId,
            action.kind === "approval" ? { outcome: "selected", optionId: action.optionId } : { outcome: "cancelled" }
          );
          await s.refreshInbox();
        });
        return;
      }
      if (action.kind === "approve_proposal" || action.kind === "discard_proposal") {
        void run(action.kind === "approve_proposal" ? tr("swarm.stepApproveProposal") : tr("swarm.stepRejectProposal"), async () => {
          await s.swarmAction(
            action.swarmId,
            action.kind === "approve_proposal" ? "/proposals/approve" : "/proposals/discard",
            action.kind === "approve_proposal" ? { names: [action.memberName], mode: action.mode } : { names: [action.memberName] }
          );
          await s.refreshSwarms();
          await s.refreshInbox();
        });
        return;
      }
      if (action.kind === "reply_blocker") {
        const memberName = action.memberName || SWARM_COORDINATOR;
        focusInboxMember(action.memberName);
        setBoardMember(memberName);
        setPostTarget(memberName);
        setPostText("@" + memberName + " ");
        s.setRightPaneState({ swarmId: action.swarmId, memberName, tab: "board" });
        return;
      }
      void run(action.kind === "merge_dry_run" ? tr("swarm.stepMergePrecheck") : tr("swarm.stepReadDiff"), async () => {
        const text = await loadSessionDiff(action.sessionId);
        let body = text;
        let precheckOk = false;
        let precheckVerdict;
        if (action.kind === "merge_dry_run") {
          let verdict = tr("swarm.precheckNotRun");
          try {
            const result = await mergeSession(action.sessionId, { dryRun: true });
            verdict = describeMerge(result, true);
            precheckOk = Boolean(
              result.ok && !(Array.isArray(result.conflicts) && result.conflicts.length > 0)
            );
          } catch (error) {
            verdict = describeError(error, tr("swarm.precheckFailed"));
          }
          precheckVerdict = verdict;
          body = verdict + "\n\n" + text;
        }
        focusInboxMember(action.memberName);
        setDiffState({
          member: action.memberName,
          sessionId: action.sessionId,
          text: body,
          precheckOk,
          precheckVerdict,
          merged: false
        });
        s.setRightPaneState({
          swarmId: action.swarmId,
          memberName: action.memberName,
          tab: full ? "activity" : "graph"
        });
      });
    }, "runInboxAction");
    if (historyProject !== null) {
      return h(SwarmArchive, {
        projectId: historyProject,
        pending,
        onBack: /* @__PURE__ */ __name(() => setHistoryProject(null), "onBack"),
        onResume: /* @__PURE__ */ __name((id) => void run(tr("swarm.restoreToGraph"), async () => {
          await s.resumeRecoveredSwarm(id);
          setHistoryProject(null);
        }), "onResume")
      });
    }
    const historyButton = h("button", {
      type: "button",
      className: "am-btn tiny",
      "data-action": "swarm-history",
      disabled: Boolean(pending),
      onClick: /* @__PURE__ */ __name(() => setHistoryProject(detail?.swarm.projectId || resolveSessionCwd(appCtx, dshSessionId)), "onClick")
    }, tr("swarm.swarmHistory"));
    if (!detail) {
      const runningSessions = s.sessions.filter((v) => v.session?.status !== "closed");
      const listSnap = getSessionsService()?.list?.getSnapshot?.();
      const archivedIds = getArchivedDshSessionIds();
      const closeRunningSession = /* @__PURE__ */ __name((view, linkedDshId) => void run(tr("common.sourceCloseSession"), async () => {
        await closeAcpSessionSafe(view.session.id, { worktree: Boolean(view.worktree) });
        if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === view.session.id) {
          await clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
        }
        if (s.sseState !== "open") await s.refreshState();
      }), "closeRunningSession");
      return h(
        "div",
        { className: "am-dock-body" },
        h("div", { className: "am-ctrl-group" }, historyButton),
        h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
        h(
          "div",
          { className: "am-empty-card" },
          tr("swarm.noActiveSwarm")
        ),
        runningSessions.length > 0 ? h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "8px" } },
          h("div", { className: "am-group-title" }, tr("swarm.runningSessions", { count: runningSessions.length })),
          ...runningSessions.map((view) => {
            const linkedDshId = s.findDshSessionByAcpSession(view.session.id);
            const canOpen = Boolean(
              linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds)
            );
            const adapterTitle = displayAdapterName(view.session.adapterId);
            const linkedTitle = canOpen ? String(
              listSnap?.byId?.[linkedDshId]?.displayTitle ?? listSnap?.byId?.[linkedDshId]?.title ?? s.bindings[linkedDshId]?.title ?? ""
            ) : "";
            const locationText = view.worktree ? tr("swarm.worktreeChip", { branch: view.worktree.branch }) : view.session.cwd;
            const hintParts = [];
            if (linkedTitle && linkedTitle !== adapterTitle) hintParts.push(linkedTitle);
            if (locationText) hintParts.push(locationText);
            if (!canOpen) hintParts.push(tr("swarm.backgroundSession"));
            return h(
              "div",
              {
                key: view.session.id,
                className: "am-tree-row",
                "data-clickable": canOpen ? "true" : void 0,
                title: canOpen ? tr("swarm.jumpToLinkedTitle") : tr("swarm.notLinkedTitle"),
                onClick: canOpen ? () => openDshSession(linkedDshId, {
                  adapterId: view.session.adapterId,
                  acpSessionId: view.session.id
                }) : void 0
              },
              h(
                "div",
                { className: "am-tree-row-head" },
                h(
                  "div",
                  { className: "am-row-title" },
                  h(AgentFace, { adapterId: view.session.adapterId, size: 16 }),
                  adapterTitle,
                  sessionPill(view)
                ),
                h(
                  "div",
                  { className: "am-tree-row-actions" },
                  canOpen ? h(
                    "button",
                    {
                      type: "button",
                      className: "am-btn tiny",
                      onClick: /* @__PURE__ */ __name((e) => {
                        e.stopPropagation();
                        openDshSession(linkedDshId, {
                          adapterId: view.session.adapterId,
                          acpSessionId: view.session.id
                        });
                      }, "onClick")
                    },
                    tr("swarm.open")
                  ) : null,
                  h(
                    "button",
                    {
                      type: "button",
                      className: "am-btn tiny danger",
                      disabled: Boolean(pending),
                      onClick: /* @__PURE__ */ __name((e) => {
                        e.stopPropagation();
                        closeRunningSession(view, linkedDshId);
                      }, "onClick")
                    },
                    tr("common.close")
                  )
                )
              ),
              h("div", { className: "am-row-hint" }, hintParts.join(" · "))
            );
          })
        ) : null
      );
    }
    const swarm3 = detail.swarm;
    const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
    const percent = budget.limit > 0 ? Math.min(100, Math.round(budget.used / budget.limit * 100)) : 0;
    const warnings = s.swarmWarnings.get(swarm3.id) || [];
    const restores = detail.pendingRestores || [];
    const memberByName = new Map(orderedMembers.map((m) => [m.name, m]));
    const proposedMembers = orderedMembers.filter((member) => member.state === "proposed");
    const parkedMembers = orderedMembers.filter(
      (member) => member.state === "waiting" && !member.sessionId && Boolean(member.brief) && !recoveryNode(detail, member)
    );
    const autonomyMode = swarm3.autonomyMode || "autonomous";
    const coldResumeEnabled = Boolean(detail.coldResume);
    const proposals = {
      autonomyMode,
      setAutonomyMode: /* @__PURE__ */ __name((mode) => {
        if (isSwarmAutonomyMode(mode)) writeStoredAutonomyMode(mode);
        void run(tr("swarm.stepSwitchAutonomy"), async () => {
          const res = await s.swarmAction(swarm3.id, "/autonomy", { mode });
          if (res.swarm) s.patchSwarm(swarm3.id, { swarm: res.swarm });
          s.notify();
        });
      }, "setAutonomyMode"),
      pending,
      feedback: proposalFeedback,
      setFeedback: setProposalFeedback,
      proposedMembers,
      parkedMembers,
      proposalAdapters: s.adapters || [],
      approve: /* @__PURE__ */ __name((names, mode) => {
        void run(mode === "start" ? tr("swarm.approveAndStart") : tr("swarm.createParkedOnly"), async () => {
          await s.swarmAction(swarm3.id, "/proposals/approve", {
            ...names ? { names } : {},
            mode
          });
          await s.refreshSwarms();
        });
      }, "approve"),
      discard: /* @__PURE__ */ __name((names) => {
        void run(tr("swarm.stepRejectProposal"), async () => {
          const feedback = proposalFeedback.trim();
          await s.swarmAction(swarm3.id, "/proposals/discard", {
            ...names ? { names } : {},
            ...feedback ? { feedback } : {}
          });
          setProposalFeedback("");
          await s.refreshSwarms();
        });
      }, "discard"),
      updateProposal: /* @__PURE__ */ __name((memberName, patch) => {
        void run(tr("swarm.saveDraftTitle"), async () => {
          const updated = await s.updateSwarmProposal(swarm3.id, memberName, patch);
          s.patchSwarmMember(swarm3.id, updated);
          s.notify();
          await s.refreshSwarms();
        });
      }, "updateProposal"),
      deleteProposal: /* @__PURE__ */ __name((memberName) => {
        void run(tr("swarm.stepDeleteDraft"), async () => {
          await s.deleteSwarmProposal(swarm3.id, memberName);
          await s.refreshSwarms();
        });
      }, "deleteProposal"),
      startParked: /* @__PURE__ */ __name((memberName) => {
        void run(tr("swarm.stepStartMember"), async () => {
          await s.swarmAction(swarm3.id, "/proposals/approve", {
            names: [memberName],
            mode: "start"
          });
          await s.refreshSwarms();
        });
      }, "startParked")
    };
    const applyMemberState = /* @__PURE__ */ __name((value) => {
      const member = memberFromResponse(value);
      if (!member) return;
      s.patchSwarmMember(swarm3.id, member);
      s.notify();
    }, "applyMemberState");
    const pauseMember = /* @__PURE__ */ __name((memberName) => void run(tr("swarm.stepPauseMember"), async () => {
      const res = await s.swarmAction(
        swarm3.id,
        `/members/${encodeURIComponent(memberName)}/pause`,
        {}
      );
      applyMemberState(res.member);
    }), "pauseMember");
    const resumeMember = /* @__PURE__ */ __name((memberName) => void run(tr("swarm.stepResumeMember"), async () => {
      const res = await s.swarmAction(
        swarm3.id,
        `/members/${encodeURIComponent(memberName)}/resume`,
        {}
      );
      applyMemberState(res.member);
    }), "resumeMember");
    const rolloverMember = /* @__PURE__ */ __name((memberName) => void run(tr("swarm.rolloverSession"), async () => {
      await s.swarmAction(swarm3.id, `/members/${encodeURIComponent(memberName)}/rollover`, {});
      await s.refreshSwarms();
    }), "rolloverMember");
    const retireMember = /* @__PURE__ */ __name((memberName) => void run(tr("swarm.removeMember"), async () => {
      await s.swarmAction(swarm3.id, `/members/${encodeURIComponent(memberName)}/retire`, {});
      await s.refreshSwarms();
    }), "retireMember");
    const addChildNode = /* @__PURE__ */ __name((memberName) => {
      setNewParent(memberName);
      setAddOpen(true);
      if (!full && tab !== "graph") {
        setTab("graph");
      }
    }, "addChildNode");
    const selectedMemberVersion = inspectedMember ? s.selectedMemberVersion(swarm3.id, inspectedMember.name) : 1;
    const versionView = inspectedMember ? s.memberHistoryView(swarm3.id, inspectedMember.name) : null;
    const versionFeed = versionView ? buildHistoryFeed(versionView.events, versionView.sessionId) : [];
    const selectVersion = /* @__PURE__ */ __name((memberName, version2) => {
      s.selectMemberVersion(swarm3.id, memberName, version2);
      s.setRightPaneState({ tab: "activity", memberName });
    }, "selectVersion");
    const sendPost = /* @__PURE__ */ __name((targetOverride) => run(tr("swarm.stepPostMessage"), async () => {
      const body = postText.trim();
      if (!body) return;
      const parsed = parseMentionedMembers(body, detail.members || []);
      const mentions = parsed.length > 0 ? parsed : [targetOverride || postTarget || SWARM_COORDINATOR];
      await s.swarmAction(swarm3.id, "/send", { body, mentions });
      setPostText("");
    }), "sendPost");
    const spawnNewMember = /* @__PURE__ */ __name(() => run(tr("swarm.dispatchMember"), async () => {
      if (!effectiveAddAdapterId || !newBrief.trim()) return;
      const res = await s.spawnSwarmMember(
        swarm3.id,
        buildSpawnPayload({
          adapterId: effectiveAddAdapterId,
          brief: newBrief.trim(),
          parent: newParent,
          name: newName,
          model: newModel,
          reasoningEffort: newEffort,
          permission: newPerm,
          workspaceMode: newWs
        })
      );
      setNewName("");
      setNewBrief("");
      setNewParent(SWARM_COORDINATOR);
      setAddOpen(false);
      if (res?.state === "proposed") {
        setTab("graph");
      } else if (res?.name) {
        inspectMember(res.name, full ? "activity" : "graph");
      }
    }), "spawnNewMember");
    const inspectedFeed = inspectedMember?.sessionId ? s.sessionFeedBySessionId.get(inspectedMember.sessionId) || [] : [];
    const inspectedActivity = inspectedMember?.sessionId ? s.activityBySession.get(inspectedMember.sessionId) || null : null;
    const inspectedPlan = inspectedActivity?.plan || [];
    const nodeActions = {
      onPause: pauseMember,
      onResume: resumeMember,
      onAddChild: addChildNode,
      onDiffMerge: openMemberDiffMerge,
      onRollover: rolloverMember,
      onRetire: retireMember
    };
    const quickAdd = {
      open: addOpen,
      parent: newParent || SWARM_COORDINATOR,
      adapterId: effectiveAddAdapterId,
      name: newName,
      model: newModel,
      effort: newEffort,
      permission: newPerm,
      workspaceMode: newWs,
      brief: newBrief,
      readyAdapters,
      caps: addCaps,
      pending,
      setAdapterId: setNewAdapterId,
      setName: setNewName,
      setModel: setNewModel,
      setEffort: setNewEffort,
      setPermission: setNewPerm,
      setWorkspaceMode: setNewWs,
      setBrief: setNewBrief,
      onSubmit: /* @__PURE__ */ __name(() => void spawnNewMember(), "onSubmit"),
      onClose: /* @__PURE__ */ __name(() => setAddOpen(false), "onClose")
    };
    const graphView = h(SwarmGraphTab, {
      swarm: swarm3,
      detail: activeDetail || detail,
      proposals,
      orderedMembers,
      inspectedMember,
      goalExpanded,
      setGoalExpanded,
      diffState,
      setDiffState,
      inspectMember,
      s: s ?? null,
      pending,
      run,
      selectedVersionOf: /* @__PURE__ */ __name((memberName) => s.selectedMemberVersion(swarm3.id, memberName), "selectedVersionOf"),
      onOpenBoard: openMemberBoard,
      onOpenDiff: openMemberDiff,
      onSelectVersion: selectVersion,
      coldResumeEnabled,
      editingProposalName,
      onEditProposal: setEditingProposalName,
      quickAdd,
      onConfirmMerge: confirmMemberMerge,
      replaySeq,
      onExitReplay: /* @__PURE__ */ __name(() => setReplaySeq(null), "onExitReplay"),
      idleFoldExpanded,
      onToggleIdleFold: /* @__PURE__ */ __name(() => setIdleFoldExpanded((prev) => !prev), "onToggleIdleFold"),
      ...nodeActions
    });
    const paneHeader = h(SwarmPaneHeader, {
      swarmId: swarm3.id,
      full,
      boardCount: detail.board?.length ?? 0,
      setTab,
      tab: tab === "board" ? "board" : full ? "activity" : "graph"
    });
    const boardView = h(SwarmBoardTab, {
      detail: activeDetail || detail,
      orderedMembers,
      memberByName,
      boardFilter,
      setBoardFilter,
      boardMember,
      setBoardMember,
      boardQuery,
      setBoardQuery,
      postText,
      setPostText,
      postTarget,
      setPostTarget,
      pending,
      sendPost,
      replaySeq,
      setReplaySeq,
      allBoardPosts
    });
    const inspectorContent = tab === "board" ? boardView : h(SwarmActivityTab, {
      orderedMembers,
      inspectedMember,
      inspectedFeed,
      inspectedPlan,
      postText,
      setPostText,
      pending,
      selectedVersion: selectedMemberVersion,
      versionView,
      versionFeed,
      onSelectVersion: selectVersion,
      sendPost,
      inspectMember,
      openMemberDiff,
      diffState
    });
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "am-dock-head", "data-variant": props.variant },
        h(
          "div",
          { className: "am-row-text" },
          s.swarms.length > 1 ? h(
            "select",
            {
              className: "am-select",
              value: swarm3.id,
              style: { maxWidth: "100%" },
              onChange: /* @__PURE__ */ __name((e) => s.setRightPaneState({ swarmId: e.target.value, memberName: null }), "onChange")
            },
            ...s.swarms.map(
              (entry) => h(
                "option",
                { key: entry.swarm.id, value: entry.swarm.id },
                shorten(entry.swarm.title || entry.swarm.goal || entry.swarm.id, 30)
              )
            )
          ) : h(
            "div",
            { className: "am-row-title" },
            shorten(swarm3.title || swarm3.goal || swarm3.id, 26),
            h(StatusPill, {
              status: swarm3.status,
              title: swarm3.attentionReason || STATUS_LABELS[swarm3.status] || swarm3.status
            })
          )
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          !full ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-role": "expand",
              title: tr("swarm.openFullscreenTitle"),
              onClick: /* @__PURE__ */ __name(() => {
                if (!openBoardPage()) {
                  s.showError(tr("chat.srcOpenSwarmPage"), tr("swarm.noFullscreenPage"), { level: "warning" });
                }
              }, "onClick")
            },
            tr("swarm.enlarge")
          ) : null,
          h(
            "select",
            {
              className: "am-select",
              "data-role": "autonomy",
              value: uiAutonomyMode(autonomyMode, "autonomous"),
              title: tr("swarm.autonomyToggleTitle"),
              onChange: /* @__PURE__ */ __name((event) => proposals.setAutonomyMode(event.target.value), "onChange")
            },
            h("option", { value: "supervised" }, AUTONOMY_LABELS.supervised),
            h("option", { value: "autonomous" }, AUTONOMY_LABELS.autonomous)
          ),
          h(
            "span",
            { className: "am-meter", title: tr("swarm.wakeBudgetTitle", { used: budget.used, limit: budget.limit }) },
            h("span", { className: "am-meter-bar" }, h("span", { className: "am-meter-fill", style: { width: `${percent}%` } })),
            h("span", null, `${budget.used}/${budget.limit}`)
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              disabled: Boolean(pending),
              onClick: /* @__PURE__ */ __name(() => void run(tr("swarm.topUpBudget"), async () => {
                const res = await s.swarmAction(swarm3.id, "/refill", {});
                if (res.budget) s.patchSwarm(swarm3.id, { budget: res.budget });
                if (res.swarm) s.patchSwarm(swarm3.id, { swarm: res.swarm });
                s.notify();
              }), "onClick")
            },
            "+20"
          ),
          historyButton,
          h("button", {
            type: "button",
            className: "am-btn tiny",
            "data-action": "hibernate-swarm",
            title: tr("swarm.hibernateTitle"),
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(tr("swarm.hibernateSwarm"), async () => {
              await s.swarmAction(swarm3.id, "/hibernate", {});
              s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm3.id);
              setHistoryProject(swarm3.projectId);
              s.notify();
            }), "onClick")
          }, pending === tr("swarm.hibernateSwarm") ? tr("swarm.hibernating") : tr("swarm.hibernate")),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny danger",
              title: tr("swarm.closeSwarmTitle"),
              disabled: Boolean(pending),
              onClick: /* @__PURE__ */ __name(() => void run(tr("swarm.closeSwarm"), async () => {
                await s.swarmAction(swarm3.id, "/shutdown", {});
                s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm3.id);
                const coordId = detail.coordinatorSessionId;
                if (coordId) {
                  const linkedDshId = s.findDshSessionByAcpSession(coordId);
                  if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
                    await closeAcpSessionSafe(coordId, { worktree: false });
                  }
                }
                s.notify();
              }), "onClick")
            },
            tr("common.close")
          )
        )
      ),
      h(AttentionInbox, { inbox: s.inbox, pending, onAction: runInboxAction }),
      h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
      ...warnings.map(
        (msg, i) => h("div", { key: i, className: "am-notice-row", "data-severity": "warning" }, msg)
      ),
      restores.length > 0 ? h(
        "div",
        { className: "am-restores", title: tr("swarm.restoreDefaultsTitle") },
        tr("swarm.restoreOnClose", { count: restores.length })
      ) : null,
      full ? h(
        "div",
        { className: "am-workbench-full-grid", "data-role": "dual-pane-workbench" },
        h("div", { className: "am-workbench-graph-col" }, graphView),
        h(
          "div",
          { className: "am-workbench-side-col" },
          paneHeader,
          inspectorContent
        )
      ) : h(
        React.Fragment,
        null,
        paneHeader,
        tab === "board" ? boardView : graphView
      )
    );
  }
  __name(SwarmWorkbench, "SwarmWorkbench");
  function SwarmSection() {
    const s = useMeshStore();
    const [formOpen, setFormOpen] = React.useState(false);
    React.useEffect(() => {
      void s.refreshSwarms();
    }, []);
    const showForm = formOpen || s.swarms.length === 0;
    return h(
      "div",
      { className: "am-swarm" },
      s.swarms.length > 0 ? h(
        "div",
        { className: "am-footer-bar" },
        h(
          "button",
          {
            type: "button",
            className: "am-btn",
            onClick: /* @__PURE__ */ __name(() => setFormOpen((value) => !value), "onClick")
          },
          showForm ? tr("swarm.collapseStartForm") : tr("swarm.startSwarm")
        ),
        h(
          "span",
          { className: "am-notice", "data-role": "workbench-shared" },
          tr("swarm.workbenchHint")
        )
      ) : null,
      showForm ? h(SwarmStartForm) : null,
      h(
        "div",
        { className: "am-dock am-root am-workbench-full" },
        h(SwarmWorkbench, { variant: "full" })
      )
    );
  }
  __name(SwarmSection, "SwarmSection");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm.ts
  function RightPaneSwarm(props) {
    return h(SwarmWorkbench, { variant: "dock", sessionId: props.sessionId });
  }
  __name(RightPaneSwarm, "RightPaneSwarm");

  // packages/dsh-plugin-agent-mesh/ui/src/swarm-focus-routing.ts
  function canWakeMember(member) {
    return member.state !== "killed" && member.state !== "stopped" && member.state !== "proposed";
  }
  __name(canWakeMember, "canWakeMember");
  function blockReasonOf(member) {
    if (member.state === "killed") return "killed";
    if (member.state === "stopped") return "stopped";
    if (member.state === "proposed") return "proposed";
    return null;
  }
  __name(blockReasonOf, "blockReasonOf");
  function addressed(member) {
    return member.name === SWARM_COORDINATOR ? "@coordinator" : `@${member.name}`;
  }
  __name(addressed, "addressed");
  function oneLine(value, fallback) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return fallback;
    return text.length > 120 ? `${text.slice(0, 117)}…` : text;
  }
  __name(oneLine, "oneLine");
  function planFocusedSend(body, members, focusMember) {
    const roster = Array.isArray(members) ? [...members] : [];
    const coordinator = roster.find((member) => member.role === "coordinator") || roster.find((member) => member.name === SWARM_COORDINATOR) || null;
    const focused = focusMember && roster.some((member) => member.name === focusMember.name) ? focusMember : coordinator;
    const explicit = parseMentionedMembers(String(body || ""), roster);
    const mentions = explicit.length > 0 ? explicit : [focused?.name || coordinator?.name || SWARM_COORDINATOR];
    const addressedMembers = [];
    for (const name of mentions) {
      if (name === "all") {
        addressedMembers.push(...roster);
        continue;
      }
      const member = roster.find((entry) => entry.name === name);
      if (member) addressedMembers.push(member);
    }
    const wakeable = addressedMembers.filter(canWakeMember);
    const primary = wakeable[0] || addressedMembers[0] || null;
    const targetText = mentions.includes("all") ? tr("swarm.allActiveMembers") : mentions.map((name) => name === SWARM_COORDINATOR ? "@coordinator" : `@${name}`).join(tr("common.listSeparator"));
    if (addressedMembers.length > 0 && wakeable.length === 0) {
      const blockedMember = addressedMembers.find((member) => blockReasonOf(member)) || primary;
      const reason = blockedMember ? blockReasonOf(blockedMember) : null;
      const label = reason === "killed" ? tr("swarm.blockedKilled") : reason === "stopped" ? tr("swarm.blockedStopped") : reason === "proposed" ? tr("swarm.blockedProposed") : tr("swarm.blockedUnwakeable");
      const subject = blockedMember ? addressed(blockedMember) : tr("swarm.blockedTargetFallback");
      return {
        mentions,
        gate: "blocked",
        blockReason: reason,
        target: blockedMember,
        hint: tr("swarm.routeBlockedHint", { subject, label }),
        confirmation: ""
      };
    }
    const failed = addressedMembers.find((member) => member.state === "failed") || null;
    if (failed) {
      const reason = oneLine(failed.lastError, tr("swarm.reasonUnrecorded"));
      return {
        mentions,
        gate: "ready",
        blockReason: null,
        target: failed,
        hint: tr("swarm.routeFailedHint", { member: addressed(failed), reason }),
        confirmation: tr("swarm.routeFailedConfirm", { target: targetText, member: addressed(failed), reason })
      };
    }
    if (mentions.length === 1 && primary && (primary.state === "working" || primary.state === "queued")) {
      return {
        mentions,
        gate: "queued",
        blockReason: null,
        target: primary,
        hint: tr("swarm.routeBusyHint", { member: addressed(primary) }),
        confirmation: tr("swarm.routeBusyConfirm", { member: addressed(primary) })
      };
    }
    return {
      mentions,
      gate: "ready",
      blockReason: null,
      target: primary,
      hint: tr("swarm.routeWakeHint", { target: targetText }),
      confirmation: tr("swarm.routeSentConfirm", { target: targetText })
    };
  }
  __name(planFocusedSend, "planFocusedSend");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-focus.ts
  function describeMemberScope(member, cwd, modelLabel, effortId, permissionPolicy) {
    const permOption = PERMISSION_POLICY_OPTIONS.find((opt) => opt.id === permissionPolicy);
    return [
      displayAdapterName(member.adapterId),
      modelLabel ? tr("swarm.focusModel", { model: modelLabel }) : null,
      effortId ? tr("swarm.focusEffort", { effort: localizeOption(EFFORT_LABELS, effortId, effortId) }) : null,
      member.branch ? tr("swarm.worktreeChip", { branch: shorten(member.branch, 28) }) : member.workspaceMode === "inherit" ? tr("swarm.focusWsInherit") : tr("swarm.focusWsIsolated"),
      cwd ? shorten(cwd, 48) : null,
      permissionPolicy !== "auto_allow" ? permOption?.shortLabel || permissionPolicy : null
    ].filter(Boolean).join(" · ");
  }
  __name(describeMemberScope, "describeMemberScope");
  function SwarmMemberFocusView(props) {
    const s = useMeshStore();
    const member = props.member;
    const swarmId = props.swarmId || "";
    const memberSessionId = member.sessionId || "";
    const [diffText, setDiffText] = React.useState("");
    const [diffPending, setDiffPending] = React.useState(false);
    const [draft, setDraft] = React.useState("");
    const [feedback, setFeedback] = React.useState("");
    const [sendPending, setSendPending] = React.useState(false);
    const [cancelling, setCancelling] = React.useState(false);
    const versions = member.sessionHistory ?? [];
    const activeVersion = member.activeVersion ?? 1;
    const selectedVersion = swarmId ? s.selectedMemberVersion(swarmId, member.name) : activeVersion;
    const viewedVersion = versions.some((entry) => entry.version === selectedVersion) ? selectedVersion : activeVersion;
    const history = swarmId ? s.memberHistoryView(swarmId, member.name) : null;
    const versionFeed = history ? buildHistoryFeed(history.events, history.sessionId) : [];
    const feed = memberSessionId ? s.sessionFeedBySessionId.get(memberSessionId) || [] : [];
    const activity = memberSessionId ? s.activityBySession.get(memberSessionId) || null : null;
    const plan = activity?.plan || [];
    const liveView = memberSessionId ? s.sessions.find((entry) => entry.session?.id === memberSessionId) || null : null;
    const liveSession = liveView?.session && liveView.session.status !== "closed" ? liveView.session : null;
    const liveSessionId = liveSession ? liveSession.id : "";
    const adapter = s.adapters.find((entry) => entry.id === member.adapterId);
    const caps = extractCaps(adapter, liveSession);
    const isProbing = s.probingIds.has(member.adapterId);
    const effectiveCeiling = props.permissionCeiling || s.swarms.find((entry) => entry.swarm.id === swarmId)?.swarm.permissionCeiling;
    const controlsDisabled = !liveSessionId || member.state === "killed";
    const disabledPolicies = effectiveCeiling === "read_only" ? ["auto_allow", "ask_user"] : void 0;
    const currentModelId = caps.models?.currentId || member.model || adapter?.defaultModelId || "";
    const currentEffortId = caps.efforts?.currentId || member.reasoningEffort || adapter?.defaultReasoningEffort || "";
    const currentModeId = caps.modes?.currentId || adapter?.defaultModeId || "";
    const currentPermissionPolicy = asPermissionPolicy(liveSession?.metadata?.permissionPolicy) || acpPolicyFromSwarmPermission(member.permission);
    const memberApprovals = memberSessionId ? s.pendingApprovals.filter((entry) => entry.sessionId === memberSessionId) : [];
    const cwd = liveView?.session?.cwd || member.worktreePath || s.settings?.defaultCwd || "";
    const historyRequested = memberSessionId ? s.hydratedFeedSessions.has(memberSessionId) : false;
    const canDiff = Boolean(!history && memberSessionId && (member.branch || member.worktreePath));
    React.useEffect(() => {
      s.ensureProbed(member.adapterId);
    }, [member.adapterId]);
    React.useEffect(() => {
      if (memberSessionId) void s.loadSessionHistory(memberSessionId);
    }, [memberSessionId]);
    React.useEffect(() => {
      setDraft("");
      setFeedback("");
    }, [member.name]);
    const handleModelChange = /* @__PURE__ */ __name(async (nextModel) => {
      if (!liveSessionId) return;
      try {
        const res = await setSessionModel(liveSessionId, nextModel);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchModel"));
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchModel"), error, { retry: /* @__PURE__ */ __name(() => handleModelChange(nextModel), "retry") });
      }
    }, "handleModelChange");
    const handleEffortChange = /* @__PURE__ */ __name(async (nextEffort) => {
      if (!liveSessionId || !caps.efforts?.configId) return;
      try {
        const res = await setSessionConfigOption(liveSessionId, caps.efforts.configId, nextEffort);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchEffort"));
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchEffort"), error, { retry: /* @__PURE__ */ __name(() => handleEffortChange(nextEffort), "retry") });
      }
    }, "handleEffortChange");
    const handleModeChange = /* @__PURE__ */ __name(async (nextMode) => {
      if (!liveSessionId) return;
      try {
        const res = await setSessionMode(liveSessionId, nextMode);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchMode"));
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchMode"), error, { retry: /* @__PURE__ */ __name(() => handleModeChange(nextMode), "retry") });
      }
    }, "handleModeChange");
    const handlePermissionChange = /* @__PURE__ */ __name(async (nextPolicy) => {
      if (!liveSessionId) return;
      try {
        const res = await setSessionPermissionPolicy(liveSessionId, nextPolicy);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchPolicy"));
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchPolicy"), error, { retry: /* @__PURE__ */ __name(() => handlePermissionChange(nextPolicy), "retry") });
      }
    }, "handlePermissionChange");
    const openDiff = /* @__PURE__ */ __name(async () => {
      if (!memberSessionId || diffPending) return;
      setDiffPending(true);
      try {
        setDiffText(await loadSessionDiff(memberSessionId));
        s.clearErrors(tr("swarm.stepReadMemberDiff"));
      } catch (error) {
        s.reportError(tr("swarm.stepReadMemberDiff"), error, { retry: openDiff });
      } finally {
        setDiffPending(false);
      }
    }, "openDiff");
    const memberRunning = member.state === "working" || member.state === "spawning" || liveSession?.status === "running";
    const cancelMemberTurn = /* @__PURE__ */ __name(async () => {
      if (cancelling || !liveSessionId) return;
      setCancelling(true);
      try {
        await cancelSession(liveSessionId);
      } catch (error) {
        s.reportError(tr("swarm.stepInterruptMember"), error, { fallback: tr("swarm.interruptFailed") });
      } finally {
        setCancelling(false);
      }
    }, "cancelMemberTurn");
    const effectiveMembers = props.members && props.members.length > 0 ? props.members : [member];
    const routePlan = planFocusedSend(draft, effectiveMembers, member);
    const canSend = Boolean(draft.trim()) && !sendPending && routePlan.gate !== "blocked";
    const submit = /* @__PURE__ */ __name(async () => {
      const text = draft.trim();
      if (!text || sendPending) return;
      if (routePlan.gate === "blocked") {
        setFeedback(routePlan.hint);
        return;
      }
      if (!swarmId) {
        setFeedback(tr("swarm.noSwarmToSend"));
        return;
      }
      setSendPending(true);
      setFeedback("");
      try {
        await s.swarmAction(swarmId, "/send", { body: text, mentions: routePlan.mentions });
        setDraft("");
        setFeedback(routePlan.confirmation);
        s.clearErrors(tr("swarm.stepSendSwarmMessage"));
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportServerError(tr("swarm.stepSendSwarmMessage"), error);
        setFeedback(describeError(error, tr("swarm.sendSwarmMessageFailed")));
      } finally {
        setSendPending(false);
      }
    }, "submit");
    const emptyText = !memberSessionId ? tr("swarm.noMemberSessionTrace") : historyRequested ? tr("swarm.memberNoSavedOutput", { member: member.name }) : tr("swarm.loadingMemberTrace", { member: member.name });
    const body = history ? h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "am-history-banner", style: { padding: "6px 10px" } },
        tr("swarm.readOnlyReplay", { version: history.version, commit: shortCommit(history.worktreeCommit) }),
        history.reason ? tr("swarm.replayReason", { reason: history.reason }) : "",
        ` · ${history.createdAt}`
      ),
      history.loading ? h("div", { className: "am-focus-empty" }, h("div", { className: "am-empty-card" }, tr("swarm.loadingHistory"))) : history.error ? h("div", { className: "am-focus-empty" }, h("div", { className: "am-empty-card" }, tr("swarm.historyLoadFailed", { error: history.error }))) : versionFeed.length > 0 ? h(TranscriptView, {
        messages: versionFeed,
        adapterId: member.adapterId,
        pair: `history:${history.sessionId}`,
        className: "am-mesh-body"
      }) : h("div", { className: "am-focus-empty" }, h("div", { className: "am-empty-card" }, tr("swarm.versionNoTranscript")))
    ) : feed.length > 0 ? h(TranscriptView, {
      messages: feed,
      adapterId: member.adapterId,
      pair: `focus:${memberSessionId || member.name}`,
      ...memberSessionId ? { streamScope: `feed:${memberSessionId}` } : {},
      busy: member.state === "working" || member.state === "queued" || member.state === "spawning" || memberApprovals.length > 0,
      waitingApproval: memberApprovals.length > 0,
      ...memberApprovals.length > 0 ? {
        phase: memberApprovals.length > 1 ? tr("swarm.awaitingApprovalCount", { count: memberApprovals.length }) : tr("chat.awaitingYourApproval")
      } : {},
      className: "am-mesh-body"
    }) : h("div", { className: "am-focus-empty" }, h("div", { className: "am-empty-card" }, emptyText));
    const routeTargetLabel = routePlan.mentions.length > 0 ? routePlan.mentions.map((name) => `@${name}`).join(" ") : `@${member.name}`;
    const statusHint = feedback || routePlan.hint;
    const modelLabel = formatModelLabel(currentModelId || member.model, caps);
    return h(
      "div",
      { className: "am-mesh am-root am-mesh-focus", "data-focus-member": member.name },
      h(
        "div",
        {
          className: "am-focus-bar",
          "data-role": "member-focus-bar",
          "data-member": member.name,
          "data-adapter": member.adapterId,
          "data-state": member.state
        },
        h(
          "div",
          { className: "am-focus-main" },
          h("span", { className: "am-focus-face" }, h(AgentFace, { adapterId: member.adapterId, size: 22 })),
          h(
            "div",
            { className: "am-focus-text" },
            h(
              "div",
              { className: "am-focus-title" },
              h("span", null, `@${member.name}`),
              h("span", { className: "am-tag" }, depthLabel(member.depth)),
              h(StatusPill, { status: member.state }),
              memberPill(s, s.swarms.find((item) => item.swarm.id === swarmId), member),
              history ? h("span", { className: "am-tag" }, tr("swarm.readOnlyVersion", { version: history.version })) : null,
              member.branch ? h(BranchIcon, { size: 13 }) : null
            ),
            h(
              "div",
              { className: "am-focus-meta" },
              describeMemberScope(
                member,
                cwd,
                modelLabel,
                currentEffortId || member.reasoningEffort || "",
                currentPermissionPolicy
              )
            )
          )
        ),
        h(
          "div",
          { className: "am-ctrl-group", style: { flexWrap: "nowrap" } },
          versions.length > 0 && swarmId ? h(
            "select",
            {
              className: "am-select am-version-select",
              style: { maxWidth: "132px", height: "24px" },
              title: tr("swarm.versionSwitchTitle"),
              value: String(viewedVersion),
              onChange: /* @__PURE__ */ __name((event) => s.selectMemberVersion(swarmId, member.name, Number(event.target.value)), "onChange")
            },
            ...versions.map(
              (entry) => h(
                "option",
                { key: entry.version, value: String(entry.version) },
                `v${entry.version}${entry.version === activeVersion ? tr("swarm.versionCurrentSuffix") : tr("swarm.versionReadOnlySuffix")}`
              )
            )
          ) : null,
          canDiff ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-role": "member-focus-diff",
              disabled: diffPending,
              title: tr("swarm.memberDiffReadTitle"),
              onClick: /* @__PURE__ */ __name(() => void openDiff(), "onClick")
            },
            diffPending ? tr("swarm.loadingEllipsis") : "Diff"
          ) : null,
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny primary",
              "data-role": "member-focus-back",
              title: tr("swarm.backToCoordinatorTitle"),
              onClick: /* @__PURE__ */ __name(() => props.onBack(), "onClick")
            },
            tr("swarm.backToCoordinator")
          )
        )
      ),
      !history && plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
      !history && diffText ? h("pre", { className: "am-diff-box" }, diffText) : null,
      body,
      !history && memberApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: memberApprovals }) : null,
      !history ? h(
        React.Fragment,
        null,
        h(
          "div",
          {
            className: "am-composer am-focus-composer",
            "data-role": "member-focus-composer"
          },
          h(
            "div",
            { className: "am-focus-composer-bar" },
            h(
              "div",
              { className: "am-focus-composer-route" },
              h(
                "span",
                {
                  className: "am-focus-route-pill",
                  "data-role": "member-focus-route",
                  "data-gate": routePlan.gate,
                  title: tr("swarm.focusRouteTitle")
                },
                h(AgentFace, { adapterId: member.adapterId, size: 14 }),
                h("span", null, `→ ${routeTargetLabel}`)
              ),
              h(
                "span",
                {
                  className: "am-focus-feedback",
                  "data-role": "member-focus-feedback",
                  "data-gate": routePlan.gate
                },
                statusHint
              )
            ),
            routePlan.gate === "blocked" ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                "data-role": "member-focus-return",
                title: tr("swarm.backToCoordinatorSendTitle"),
                onClick: /* @__PURE__ */ __name(() => props.onBack(), "onClick")
              },
              tr("swarm.backToCoordinator")
            ) : null
          ),
          h("textarea", {
            className: "am-textarea am-focus-input",
            "data-role": "member-focus-input",
            rows: 2,
            value: draft,
            disabled: sendPending,
            placeholder: tr("swarm.focusPlaceholder", { member: member.name }),
            "aria-label": tr("swarm.focusInputAria", { member: member.name }),
            onChange: /* @__PURE__ */ __name((event) => {
              setDraft(event.target.value);
              setFeedback("");
            }, "onChange"),
            onKeyDown: /* @__PURE__ */ __name((event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent?.isComposing) {
                event.preventDefault();
                void submit();
              }
            }, "onKeyDown")
          }),
          h(
            "div",
            { className: "am-bar" },
            h(
              "div",
              { className: "am-ctrl-group am-focus-bar-left" },
              h(ModelConfigSwitch, {
                caps,
                isProbing,
                disabled: controlsDisabled,
                title: controlsDisabled ? tr("swarm.noSessionNoModel") : tr("swarm.adjustMemberModel", { member: member.name }),
                currentModelId,
                currentEffortId,
                currentModeId,
                onModelChange: /* @__PURE__ */ __name((nextModel) => void handleModelChange(nextModel), "onModelChange"),
                onEffortChange: /* @__PURE__ */ __name((nextEffort) => void handleEffortChange(nextEffort), "onEffortChange"),
                onModeChange: /* @__PURE__ */ __name((nextMode) => void handleModeChange(nextMode), "onModeChange")
              }),
              h(PermissionSwitch, {
                value: currentPermissionPolicy,
                disabled: controlsDisabled,
                disabledPolicies,
                disabledReason: tr("swarm.readOnlyCeiling"),
                title: controlsDisabled ? tr("swarm.noSessionNoPolicy") : tr("swarm.adjustMemberPolicy", { member: member.name }),
                onChange: /* @__PURE__ */ __name((nextPolicy) => {
                  if (typeof nextPolicy === "string") void handlePermissionChange(nextPolicy);
                }, "onChange")
              })
            ),
            h(
              "div",
              { className: "am-ctrl-group" },
              memberRunning && liveSessionId && !sendPending ? h(
                "button",
                {
                  type: "button",
                  className: "am-send-circle",
                  "data-role": "member-focus-stop",
                  "data-action": "stop",
                  ...cancelling ? { "data-sending": "true", "aria-busy": "true" } : {},
                  "aria-label": cancelling ? tr("chat.interrupting") : tr("chat.stop"),
                  title: cancelling ? tr("chat.interrupting") : tr("swarm.stopMemberTurn", { member: member.name }),
                  disabled: cancelling,
                  onClick: /* @__PURE__ */ __name(() => void cancelMemberTurn(), "onClick")
                },
                cancelling ? h(SendSpinnerIcon) : h(StopIcon)
              ) : null,
              !memberRunning || !liveSessionId || sendPending || Boolean(draft.trim()) ? h(
                "button",
                {
                  type: "button",
                  className: "am-send-circle",
                  "data-role": "member-focus-send",
                  "data-action": sendPending ? "sending" : "send",
                  ...sendPending ? { "data-sending": "true", "aria-busy": "true" } : {},
                  "aria-label": sendPending ? tr("chat.sending") : tr("common.send"),
                  disabled: !canSend,
                  title: routePlan.gate === "blocked" ? routePlan.hint : tr("swarm.sendEnter"),
                  onClick: /* @__PURE__ */ __name(() => void submit(), "onClick")
                },
                sendPending ? h(SendSpinnerIcon) : h(SendIcon)
              ) : null
            )
          )
        ),
        h(
          "div",
          { className: "am-status-row" },
          h(UsageMeter, { usage: liveSession?.usage }),
          h(ToastStack)
        )
      ) : null
    );
  }
  __name(SwarmMemberFocusView, "SwarmMemberFocusView");

  // packages/dsh-plugin-agent-mesh/ui/src/components/conversation.ts
  var MERGE_STRATEGIES = [
    { id: "merge", label: "merge" },
    { id: "ff-only", label: "ff-only" },
    { id: "squash", label: "squash" }
  ];
  function isReadOnlyWorktreeStep(label) {
    return label === tr("swarm.stepReadDiff") || label === tr("swarm.stepMergePrecheck");
  }
  __name(isReadOnlyWorktreeStep, "isReadOnlyWorktreeStep");
  function WorktreeActions(props) {
    const [strategy, setStrategy] = React.useState("merge");
    const [commitMessage, setCommitMessage] = React.useState("");
    const [pending, setPending] = React.useState("");
    const run = /* @__PURE__ */ __name(async (label, action) => {
      if (pending) return;
      setPending(label);
      try {
        await action();
        store.clearErrors(label);
      } catch (error) {
        store.reportError(label, error, isReadOnlyWorktreeStep(label) ? { retry: /* @__PURE__ */ __name(() => run(label, action), "retry") } : {});
      } finally {
        setPending("");
      }
    }, "run");
    const actions = [];
    if (props.worktree) {
      actions.push(
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(tr("swarm.stepReadDiff"), async () => props.onDiff(await loadSessionDiff(props.sessionId))), "onClick")
          },
          "Diff"
        ),
        h(
          "select",
          {
            className: "am-ghost-select",
            value: strategy,
            title: tr("chat.mergeStrategy"),
            onChange: /* @__PURE__ */ __name((event) => setStrategy(event.target.value), "onChange")
          },
          ...MERGE_STRATEGIES.map(
            (item) => h("option", { key: item.id, value: item.id }, item.label)
          )
        ),
        h("input", {
          className: "am-ghost-input",
          value: commitMessage,
          placeholder: tr("chat.commitMessagePlaceholder"),
          title: tr("chat.commitMessageTitle"),
          onChange: /* @__PURE__ */ __name((event) => setCommitMessage(event.target.value), "onChange")
        }),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(
              tr("swarm.stepMergePrecheck"),
              () => mergeSession(props.sessionId, {
                dryRun: true,
                strategy,
                commitMessage: commitMessage.trim() || void 0
              }).then((result) => props.onMerge?.(result, true))
            ), "onClick")
          },
          tr("chat.precheck")
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(
              tr("chat.merge"),
              () => mergeSession(props.sessionId, {
                dryRun: false,
                strategy,
                commitMessage: commitMessage.trim() || void 0
              }).then((result) => props.onMerge?.(result, false))
            ), "onClick")
          },
          tr("chat.merge")
        )
      );
    }
    if (props.onClosed) {
      actions.push(
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => void run(tr("common.sourceCloseSession"), async () => {
              await closeAcpSession(props.sessionId, { worktree: props.worktree });
              props.onClosed?.();
            }), "onClick")
          },
          tr("common.close")
        )
      );
    }
    return h("div", { className: "am-ctrl-group" }, ...actions);
  }
  __name(WorktreeActions, "WorktreeActions");
  function swarmProgress(detail) {
    const { members, swarm: swarm3, board } = detail;
    if (swarm3.status === "paused") return { running: false, label: tr("chat.swarmPaused") };
    if (swarm3.status === "closed") return { running: false, label: tr("chat.swarmClosed") };
    if (swarm3.status === "needs_attention") return { running: false, label: tr("chat.swarmNeedsAttention") };
    const active = members.filter((m) => ["working", "spawning", "queued"].includes(m.state));
    if (active.length > 1) return { running: true, label: tr("chat.membersBusy", { count: active.length }) };
    const member = active[0];
    if (member) {
      const action = member.state === "spawning" ? tr("common.statusSpawning") : member.state === "queued" ? tr("common.statusQueued") : tr("common.statusWorking");
      return { running: true, label: `@${member.name} ${action}` };
    }
    const failed = members.find((m) => m.state === "failed");
    if (failed) return { running: false, label: tr("chat.memberFailed", { member: failed.name }) };
    if (members.some((m) => m.state === "proposed")) return { running: false, label: tr("chat.phaseAwaitingApproval") };
    const coordinator = members.find((m) => m.role === "coordinator");
    const result = board?.[board.length - 1];
    if (coordinator && result?.kind === "result" && result.sender !== coordinator.name && result.seq > coordinator.deliveredSeq) {
      return { running: false, label: tr("chat.resultNotDelivered", { seq: result.seq }) };
    }
    return { running: false, label: tr("chat.noMemberRunning") };
  }
  __name(swarmProgress, "swarmProgress");
  function MeshConversation(props) {
    const s = useMeshStore();
    const sessionId = props.matched?.sessionId || props.sessionId;
    const active = s.targetFor(sessionId);
    const [diffOpen, setDiffOpen] = React.useState(false);
    const [splitError, setSplitError] = React.useState("");
    const [cancelling, setCancelling] = React.useState(false);
    const [seedDraft, setSeedDraft] = React.useState(null);
    const pair = `${sessionId}:${active}`;
    const adapter = s.adapters.find((a) => a.id === active);
    const boundSessionId = s.boundSessionByPair.get(pair);
    const liveView = boundSessionId ? s.sessions.find((v) => v.session?.id === boundSessionId) : null;
    const liveBoundSessionId = boundSessionId && liveView && liveView.session?.status !== "closed" ? boundSessionId : "";
    const activeSwarm = s.findSwarmForSession(sessionId);
    const focusedMember = activeSwarm ? s.focusedSwarmMember(sessionId) : null;
    const focusedWorker = focusedMember && focusedMember.role !== "coordinator" ? focusedMember : null;
    const swarmDraft = s.getSwarmDraft(sessionId);
    const swarmMode = Boolean(activeSwarm || swarmDraft.active);
    const [swarmBusy, setSwarmBusy] = React.useState(false);
    const progress = activeSwarm && activeSwarm.coordinatorSessionId === boundSessionId ? swarmProgress(activeSwarm) : void 0;
    const caps = extractCaps(adapter, liveView?.session);
    const isProbing = s.probingIds.has(active);
    const wsMode = s.getWorkspaceMode(sessionId);
    const busy = s.busyPairs.has(pair);
    const sessionRunning = liveView?.session?.status === "running";
    const swarmRunning = Boolean(progress?.running);
    const activeRunning = activeSwarm && progress ? swarmRunning : sessionRunning;
    const composerBusy = busy || swarmBusy || activeRunning;
    const diffText = s.diffByPair.get(pair);
    const history = s.messagesByPair.get(pair) || [];
    const messages = activeSwarm && progress ? withBoardResults(history, activeSwarm) : history;
    const cwd = liveView?.session?.cwd || resolveSessionCwd(appCtx, sessionId);
    const promptCaps = liveView?.session?.agentCapabilities?.promptCapabilities ?? null;
    const supportsNativeSteering = sessionSupportsNativeSteering(liveView, adapter);
    const supportsFork = sessionSupportsNativeFork(liveView, adapter);
    const rewindableMessages = messages.filter((m) => m.role === "user" && Boolean(m.cursorId));
    const hasRewindableCursor = rewindableMessages.length > 0;
    const catalog = useSkillCatalog(active, cwd || s.settings?.defaultCwd || "");
    const commands = skillComposerCommands(catalog, boundSessionId ? s.commandsBySession.get(boundSessionId) || [] : []);
    const queue = s.queueByPair.get(pair) || [];
    const plan = s.planByPair.get(pair) || [];
    const notices = s.noticesByPair.get(pair) || [];
    const pairStats = s.statsByPair.get(pair);
    React.useEffect(() => {
      setSplitError("");
    }, [sessionId]);
    React.useEffect(() => {
      s.ensureProbed(active);
    }, [active]);
    React.useEffect(() => {
      s.ensureTranscript(pair);
    }, [pair, s.bindings[sessionId]?.updatedAt]);
    React.useEffect(() => {
      if (!liveBoundSessionId && wsMode === "inherit" && cwd) {
        s.prewarmAgent(active, cwd);
      }
    }, [active, liveBoundSessionId, wsMode, cwd, s.settings?.interactiveWarmMode]);
    React.useEffect(() => {
      if (focusedWorker?.sessionId) void s.loadSessionHistory(focusedWorker.sessionId);
    }, [focusedWorker?.sessionId]);
    const currentModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || caps.models?.currentId || "";
    const currentEffortId = s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || caps.efforts?.currentId || "";
    const currentModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || caps.modes?.currentId || "";
    const currentPermissionPolicy = s.selectedPermissionByPair.get(pair) || asPermissionPolicy(liveView?.session?.metadata?.permissionPolicy) || adapter?.permissionPolicy || s.settings?.defaultPermissionPolicy || "ask_user";
    const handleModelChange = /* @__PURE__ */ __name(async (nextModel) => {
      s.selectedModelByPair.set(pair, nextModel);
      s.notify();
      if (!liveBoundSessionId) return;
      try {
        const res = await setSessionModel(liveBoundSessionId, nextModel);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchModel"));
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchModel"), error, { retry: /* @__PURE__ */ __name(() => handleModelChange(nextModel), "retry") });
      }
      if (s.sseState !== "open") await s.refreshState();
    }, "handleModelChange");
    const handleEffortChange = /* @__PURE__ */ __name(async (nextEffort) => {
      s.selectedEffortByPair.set(pair, nextEffort);
      s.notify();
      if (!liveBoundSessionId || !caps.efforts?.configId) return;
      try {
        const res = await setSessionConfigOption(liveBoundSessionId, caps.efforts.configId, nextEffort);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchEffort"));
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchEffort"), error, { retry: /* @__PURE__ */ __name(() => handleEffortChange(nextEffort), "retry") });
      }
      if (s.sseState !== "open") await s.refreshState();
    }, "handleEffortChange");
    const handleModeChange = /* @__PURE__ */ __name(async (nextMode) => {
      s.selectedModeByPair.set(pair, nextMode);
      s.notify();
      if (!liveBoundSessionId) return;
      try {
        const res = await setSessionMode(liveBoundSessionId, nextMode);
        if (res?.session) {
          s.mergeSessionView(res.session);
          s.notify();
        }
        s.clearErrors(tr("swarm.stepSwitchMode"));
      } catch (error) {
        s.reportError(tr("swarm.stepSwitchMode"), error, { retry: /* @__PURE__ */ __name(() => handleModeChange(nextMode), "retry") });
      }
      if (s.sseState !== "open") await s.refreshState();
    }, "handleModeChange");
    const handlePermissionChange = /* @__PURE__ */ __name(async (nextPolicy) => {
      s.selectedPermissionByPair.set(pair, nextPolicy);
      s.notify();
      if (liveBoundSessionId) {
        try {
          const res = await setSessionPermissionPolicy(liveBoundSessionId, nextPolicy);
          if (res?.session) {
            s.mergeSessionView(res.session);
            s.notify();
          }
          s.clearErrors(tr("swarm.stepSwitchPolicy"));
        } catch (error) {
          s.reportError(tr("swarm.stepSwitchPolicy"), error, { retry: /* @__PURE__ */ __name(() => handlePermissionChange(nextPolicy), "retry") });
        }
      }
      await persistBinding(sessionId, active, { permissionPolicy: nextPolicy, metadataOnly: Boolean(activeSwarm) });
      if (s.sseState !== "open") await s.refreshState();
    }, "handlePermissionChange");
    const cancelTurn = /* @__PURE__ */ __name(async () => {
      if (cancelling) return;
      setCancelling(true);
      try {
        const stopped = await cancelAsk(pair);
        if (stopped?.cancelled) return;
        const sessionIds = /* @__PURE__ */ new Set();
        if (activeSwarm) {
          for (const member of activeSwarm.members || []) {
            if (member.sessionId && (member.state === "working" || s.sessions.some(
              (v) => v.session?.id === member.sessionId && v.session.status === "running"
            ))) {
              sessionIds.add(member.sessionId);
            }
          }
        }
        if (liveBoundSessionId && (sessionIds.size === 0 || sessionRunning)) {
          sessionIds.add(liveBoundSessionId);
        }
        if (sessionIds.size === 0) {
          s.showError(tr("chat.srcInterruptTurn"), tr("chat.noTurnToInterrupt"), { level: "info" });
          return;
        }
        const results = await Promise.allSettled(
          Array.from(sessionIds, (id) => cancelSession(id))
        );
        const firstRejected = results.find(
          (r) => r.status === "rejected"
        );
        if (firstRejected && results.every((r) => r.status === "rejected")) {
          throw firstRejected.reason;
        }
      } catch (error) {
        s.reportError(tr("chat.srcInterruptTurn"), error, { fallback: tr("swarm.interruptFailed") });
      } finally {
        setCancelling(false);
      }
    }, "cancelTurn");
    const closeConversation = /* @__PURE__ */ __name(async () => {
      if (liveBoundSessionId) {
        try {
          await closeAcpSessionSafe(liveBoundSessionId, { worktree: Boolean(liveView?.worktree) });
        } catch (error) {
          s.reportError(tr("common.sourceCloseSession"), error);
        }
      }
      await s.setTarget(sessionId, "dsh");
    }, "closeConversation");
    const handleRewindMessage = /* @__PURE__ */ __name(async (message) => {
      if (!message.cursorId) return;
      const restoredText = await rewindConversationToMessage({
        sessionKey: sessionId,
        adapterId: active,
        messageId: message.id,
        cursorId: message.cursorId
      });
      if (restoredText !== null) {
        setSeedDraft((prev) => ({ seq: (prev?.seq ?? 0) + 1, text: restoredText }));
      }
    }, "handleRewindMessage");
    const relatedApprovals = filterSessionApprovals(
      s.pendingApprovals,
      liveBoundSessionId,
      active,
      composerBusy
    );
    const blankComposer = messages.length === 0 && !liveBoundSessionId && !activeSwarm && !props.inPane;
    const blankRef = React.useRef(null);
    (React.useLayoutEffect ?? React.useEffect)(() => {
      const wrap = blankRef.current;
      if (!wrap || typeof window === "undefined") return void 0;
      wrap.style.removeProperty("margin-top");
      wrap.style.removeProperty("padding-bottom");
      if (!blankComposer) return void 0;
      const content = wrap.closest("[data-conversation-content]");
      const anchor = store.heroAnchors.get(sessionId);
      const card = wrap.querySelector(".am-composer");
      if (content?.getAttribute("data-content-phase") !== "hero" || !anchor || !card) return void 0;
      const stack = wrap.previousElementSibling?.firstElementChild;
      const stackStyle = stack ? window.getComputedStyle(stack) : null;
      const gap = Number.parseFloat(stackStyle?.rowGap || "") || 8;
      const pad = Number.parseFloat(stackStyle?.paddingBottom || "") || 32;
      const place = /* @__PURE__ */ __name(() => {
        const height = card.getBoundingClientRect().height;
        wrap.style.marginTop = `${Math.round(gap - pad)}px`;
        wrap.style.paddingBottom = `${Math.round(Math.max(0, anchor.height - height) + pad)}px`;
      }, "place");
      place();
      if (typeof ResizeObserver === "undefined") return void 0;
      const observer = new ResizeObserver(place);
      observer.observe(card);
      return () => observer.disconnect();
    }, [blankComposer, sessionId, messages.length]);
    if (focusedWorker) {
      return h(SwarmMemberFocusView, {
        member: focusedWorker,
        members: activeSwarm?.members || [],
        swarmId: activeSwarm?.swarm.id || "",
        permissionCeiling: activeSwarm?.swarm.permissionCeiling,
        onBack: /* @__PURE__ */ __name(() => {
          s.clearSwarmFocus(sessionId);
          s.setRightPaneState({ memberName: null });
        }, "onBack")
      });
    }
    const pickAgent = /* @__PURE__ */ __name((adapterId) => {
      if (adapterId === active) return;
      const keepSwarmTakeover = Boolean(swarmMode);
      const blank = s.messageCount(sessionId) === 0;
      if (blank) {
        void s.setTarget(sessionId, adapterId, { takeover: keepSwarmTakeover });
        return;
      }
      void startConversation({
        adapterId,
        baseSessionId: sessionId,
        workspaceMode: wsMode,
        draft: s.composerDrafts.get(sessionId) || ""
      });
    }, "pickAgent");
    const exitSwarmMode = /* @__PURE__ */ __name(() => {
      if (active === "dsh" && !liveBoundSessionId && s.messageCount(sessionId) === 0) {
        void s.setTarget(sessionId, "dsh");
      }
    }, "exitSwarmMode");
    const openSwarmDock = /* @__PURE__ */ __name((tab = "graph", memberName = null) => {
      const targetSwarmId = activeSwarm?.swarm?.id || s.swarms[0]?.swarm?.id || null;
      setSplitError(
        openRightPane({
          mode: "swarm",
          dshSessionId: sessionId,
          swarmId: targetSwarmId,
          tab,
          memberName
        })
      );
    }, "openSwarmDock");
    const handleSwarmSend = /* @__PURE__ */ __name(async (text, segments = []) => {
      const cleanText = String(text || "").trim();
      if (!cleanText || swarmBusy) return;
      setSwarmBusy(true);
      const { slotsPayload } = resolveSwarmSlots(swarmDraft.slots || []);
      const userMessagePayload = {
        role: "user",
        text: cleanText,
        ...Array.isArray(segments) && segments.length > 0 ? { segments } : {}
      };
      const explicitModelId = s.selectedModelByPair.get(pair) || adapter?.defaultModelId || "";
      const explicitEffortId = s.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort || "";
      const explicitModeId = s.selectedModeByPair.get(pair) || adapter?.defaultModeId || "";
      try {
        if (!activeSwarm) {
          const readyAdapterIds = s.adapters.filter((a) => a.found && a.enabled).map((a) => a.id);
          const payload = {
            conversationId: sessionId,
            goal: cleanText,
            permissionCeiling: swarmDraft.permissionCeiling || "workspace_full",
            autonomyMode: swarmDraft.autonomyMode || "supervised",
            allowedAdapters: readyAdapterIds,
            ...slotsPayload.length > 0 ? { slots: slotsPayload } : {},
            ...liveBoundSessionId ? { coordinatorSessionId: liveBoundSessionId } : {
              coordinatorAdapterId: active,
              cwd: cwd || void 0,
              ...explicitModelId ? { coordinatorModelId: explicitModelId } : {},
              ...explicitEffortId ? { coordinatorReasoningEffort: explicitEffortId } : {},
              ...explicitModeId ? { coordinatorModeId: explicitModeId } : {},
              coordinatorPermissionPolicy: currentPermissionPolicy || void 0
            }
          };
          s.appendMessage(pair, userMessagePayload);
          await persistBinding(sessionId, active, {
            title: cleanText.slice(0, 28) || displayAdapterName(active),
            cwd: cwd || "",
            workspaceMode: wsMode,
            modelId: currentModelId,
            reasoningEffort: currentEffortId,
            modeId: currentModeId,
            permissionPolicy: currentPermissionPolicy
          });
          const detail = await s.startSwarm(payload);
          s.clearErrors(tr("chat.srcStartSwarm"));
          if (detail?.coordinatorSessionId) {
            s.boundSessionByPair.set(pair, detail.coordinatorSessionId);
          }
          s.appendMessage(pair, {
            role: "tool",
            text: tr("chat.swarmStarted", { count: (detail.members || []).length }),
            kind: "swarm_receipt"
          });
          s.setSwarmDraft(sessionId, { active: false, slots: [] });
          setSplitError(
            openRightPane({
              mode: "swarm",
              dshSessionId: sessionId,
              swarmId: detail.swarm.id,
              tab: "graph"
            })
          );
          if (s.sseState !== "open") await s.refreshState();
          return;
        }
        const focusMember = s.focusedSwarmMember(sessionId);
        const focusIsCoordinator = !focusMember || focusMember.role === "coordinator" || focusMember.name === SWARM_COORDINATOR;
        const plan2 = planFocusedSend(cleanText, activeSwarm.members || [], focusMember);
        if (plan2.gate === "blocked") {
          s.showError(tr("chat.sendSwarmInstruction"), plan2.hint, { level: "warning" });
          return;
        }
        s.appendMessage(pair, userMessagePayload);
        await s.swarmAction(activeSwarm.swarm.id, "/send", {
          body: cleanText,
          fromConversation: true,
          mentions: plan2.mentions,
          ...focusIsCoordinator && slotsPayload.length > 0 ? { slots: slotsPayload } : {}
        });
        s.clearErrors(tr("chat.sendSwarmInstruction"));
        s.appendMessage(pair, { role: "tool", text: plan2.confirmation, kind: "swarm_receipt" });
        s.setSwarmDraft(sessionId, { slots: [] });
        if (s.sseState !== "open") await s.refreshSwarms();
      } catch (error) {
        s.reportServerError(activeSwarm ? tr("chat.sendSwarmInstruction") : tr("chat.srcStartSwarm"), error);
      } finally {
        setSwarmBusy(false);
      }
    }, "handleSwarmSend");
    const composerControls = h(
      React.Fragment,
      null,
      h(AgentSwitch, {
        current: active,
        onPick: pickAgent,
        onEnd: /* @__PURE__ */ __name(() => void closeConversation(), "onEnd")
      }),
      liveBoundSessionId ? sessionPill(liveView) : null,
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn am-swarm-toggle",
          "aria-label": activeSwarm ? tr("chat.swarmOn") : tr("swarm.purposeSwarmLabel"),
          "data-on": String(swarmMode),
          title: activeSwarm ? tr("chat.swarmToggleActiveTitle") : tr("chat.swarmToggleTitle"),
          onClick: /* @__PURE__ */ __name(() => {
            if (activeSwarm) {
              openSwarmDock("graph");
              return;
            }
            const nextActive = !swarmDraft.active;
            s.setSwarmDraft(sessionId, { active: nextActive });
            if (!nextActive) exitSwarmMode();
          }, "onClick")
        },
        h("span", { className: "am-swarm-toggle-icon", "aria-hidden": true }, h(SwarmIcon, {})),
        h("span", { className: "am-swarm-toggle-label" }, activeSwarm ? tr("chat.swarmOn") : tr("swarm.purposeSwarmLabel"))
      ),
      h(ModelConfigSwitch, {
        caps,
        isProbing,
        currentModelId,
        currentEffortId,
        currentModeId,
        onModelChange: /* @__PURE__ */ __name((nextModel) => void handleModelChange(nextModel), "onModelChange"),
        onEffortChange: /* @__PURE__ */ __name((nextEffort) => void handleEffortChange(nextEffort), "onEffortChange"),
        onModeChange: /* @__PURE__ */ __name((nextMode) => void handleModeChange(nextMode), "onModeChange")
      }),
      h(PermissionSwitch, {
        value: currentPermissionPolicy,
        onChange: /* @__PURE__ */ __name((nextPolicy) => {
          if (typeof nextPolicy === "string") void handlePermissionChange(nextPolicy);
        }, "onChange")
      }),
      !liveBoundSessionId ? h(WorktreeToggle, {
        mode: wsMode,
        onChange: /* @__PURE__ */ __name((mode) => {
          if (mode === "inherit" || mode === "worktree") s.setWorkspaceMode(sessionId, mode);
        }, "onChange")
      }) : null
    );
    return h(
      "div",
      {
        className: `am-mesh am-root${props.inPane ? " am-mesh-pane" : ""}${blankComposer ? " am-mesh-blank" : ""}`,
        ref: blankRef
      },
      liveView?.worktree && liveBoundSessionId ? h(
        "div",
        { className: "am-mesh-head" },
        h(
          "span",
          { className: "am-mesh-id" },
          h(BranchIcon, { size: 14 }),
          h("span", null, liveView.worktree.branch)
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          h(WorktreeActions, {
            sessionId: liveBoundSessionId,
            worktree: true,
            onDiff: /* @__PURE__ */ __name((text) => {
              s.diffByPair.set(pair, text);
              setDiffOpen(true);
              s.notify();
            }, "onDiff"),
            onMerge: /* @__PURE__ */ __name((result, dryRun) => s.appendMessage(pair, {
              role: "tool",
              text: describeMerge(result, dryRun),
              kind: "panel_notice"
            }), "onMerge")
          })
        )
      ) : null,
      activeSwarm && !props.inPane ? h(
        "div",
        { className: "am-swarm-strip" },
        h(
          "div",
          { className: "am-swarm-strip-main" },
          h(StatusPill, {
            status: activeSwarm.swarm.status === "active" && progress && !progress.running ? "waiting" : activeSwarm.swarm.status
          }),
          h("strong", null, shorten(activeSwarm.swarm.title || activeSwarm.swarm.goal || tr("chat.swarmFallbackTitle"), 36)),
          h(
            "span",
            { className: "am-dim" },
            tr("swarm.swarmBarMeta", {
              count: (activeSwarm.members || []).length,
              subAgents: (activeSwarm.members || []).some((m) => m.depth >= 2) ? tr("swarm.subAgentsSuffix", { count: (activeSwarm.members || []).filter((m) => m.depth >= 2).length }) : "",
              used: activeSwarm.budget?.used ?? 0,
              limit: activeSwarm.budget?.limit ?? 0
            })
          )
        ),
        h(
          "div",
          { className: "am-ctrl-group" },
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => openSwarmDock("graph"), "onClick") },
            tr("chat.collaborationGraph")
          ),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => openSwarmDock("board"), "onClick") },
            tr("chat.boardCount", { count: (activeSwarm.board || []).length })
          ),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => openSwarmDock("activity"), "onClick") },
            tr("chat.subAgentActivity")
          )
        )
      ) : null,
      plan.length > 0 ? h(PlanBlock, { entries: plan }) : null,
      splitError ? h(
        "div",
        { className: "am-error-inline", role: "alert" },
        splitError,
        h(
          "button",
          { type: "button", className: "am-chip-x", title: tr("common.close"), onClick: /* @__PURE__ */ __name(() => setSplitError(""), "onClick") },
          "×"
        )
      ) : null,
      h(NoticeRows, { notices, onDismiss: /* @__PURE__ */ __name((id) => s.dismissNotice(pair, id), "onDismiss") }),
      messages.length > 0 ? h(TranscriptView, {
        messages,
        adapterId: active,
        pair,
        streamScope: `chat:${pair}`,
        lastTurnMs: progress ? void 0 : pairStats?.lastMs,
        busy: composerBusy || relatedApprovals.length > 0,
        waitingApproval: relatedApprovals.length > 0,
        phase: relatedApprovals.length > 0 ? relatedApprovals.length > 1 ? tr("swarm.awaitingApprovalCount", { count: relatedApprovals.length }) : tr("chat.awaitingYourApproval") : swarmBusy ? tr("chat.submittingSwarm") : progress?.running ? progress.label : busy && !liveBoundSessionId ? tr("chat.connectingSession") : void 0,
        idleLabel: progress?.running ? void 0 : progress?.label,
        onRewind: /* @__PURE__ */ __name((m) => void handleRewindMessage(m), "onRewind")
      }) : h(
        "div",
        { className: "am-empty-state" },
        h("span", { className: "am-empty-face" }, h(AgentFace, { adapterId: active, size: 64 })),
        h("div", { className: "am-empty-title" }, tr("chat.chatWith", { agent: displayAdapterName(active, adapter?.title) })),
        h(
          "div",
          { className: "am-empty-hint" },
          tr("chat.heroHint")
        )
      ),
      diffOpen && diffText ? h("pre", { className: "am-diff-box" }, diffText) : null,
      relatedApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: relatedApprovals }) : null,
      h(MeshComposer, {
        sessionId,
        adapterId: active,
        adapterTitle: adapter?.title,
        pair,
        busy: busy || swarmBusy || !activeSwarm && sessionRunning,
        canStop: composerBusy,
        sending: swarmBusy,
        stopping: cancelling,
        cwd,
        promptCaps,
        commands,
        queue,
        swarmMode,
        activeSwarm,
        swarmDraft,
        supportsNativeSteering,
        supportsFork,
        hasRewindableCursor,
        hasBoundSession: Boolean(liveBoundSessionId),
        hasWorktree: Boolean(liveView?.worktree && liveBoundSessionId),
        seedDraft,
        onOpenSwarmDock: /* @__PURE__ */ __name(() => openSwarmDock("graph"), "onOpenSwarmDock"),
        onExitSwarm: exitSwarmMode,
        onSwarmSend: /* @__PURE__ */ __name((text, segments) => void handleSwarmSend(text, segments), "onSwarmSend"),
        controls: composerControls,
        meter: h(UsageMeter, {
          usage: s.usageByPair.get(pair),
          totals: s.tokenTotalsByPair.get(pair),
          stats: s.statsByPair.get(pair)
        }),
        onSend: /* @__PURE__ */ __name((text, content, attachments) => void sendToExternalAgent({
          sessionKey: sessionId,
          adapterId: active,
          prompt: text,
          content,
          attachments,
          cwd
        }), "onSend"),
        onInterject: /* @__PURE__ */ __name((text, content, attachments) => void interjectMessage({
          sessionKey: sessionId,
          adapterId: active,
          prompt: text,
          content,
          attachments,
          cwd
        }), "onInterject"),
        onFork: /* @__PURE__ */ __name(() => void forkConversation({ sessionKey: sessionId, adapterId: active, cwd }), "onFork"),
        onRewindLatest: /* @__PURE__ */ __name(() => {
          const latest = rewindableMessages[rewindableMessages.length - 1];
          if (latest) void handleRewindMessage(latest);
        }, "onRewindLatest"),
        onNewSession: /* @__PURE__ */ __name(() => void closeConversation(), "onNewSession"),
        onShowDiff: /* @__PURE__ */ __name(() => {
          if (!liveBoundSessionId) return;
          void loadSessionDiff(liveBoundSessionId).then((text) => {
            s.diffByPair.set(pair, text);
            s.clearErrors(tr("swarm.stepReadDiff"));
            setDiffOpen(true);
            s.notify();
          }).catch((error) => s.reportError(tr("swarm.stepReadDiff"), error));
        }, "onShowDiff"),
        onQueue: /* @__PURE__ */ __name((item) => s.enqueue(pair, item), "onQueue"),
        onDequeue: /* @__PURE__ */ __name((id) => s.dequeue(pair, id), "onDequeue"),
        onSteer: /* @__PURE__ */ __name((id) => void steerQueuedItem({ sessionKey: sessionId, adapterId: active, cwd, itemId: id }), "onSteer"),
        onCancel: /* @__PURE__ */ __name(() => void cancelTurn(), "onCancel")
      })
    );
  }
  __name(MeshConversation, "MeshConversation");
  function RightPaneTabTitle() {
    const swarmCount = useMeshStore((s) => s.swarms.length);
    return h(
      "span",
      { style: { display: "inline-flex", alignItems: "center", gap: "6px" } },
      h(AgentMeshNavIcon, { size: 15 }),
      h("span", null, swarmCount > 0 ? tr("chat.swarmBoardCount", { count: swarmCount }) : tr("swarm.boardTitle"))
    );
  }
  __name(RightPaneTabTitle, "RightPaneTabTitle");
  function RightPaneConversation(props) {
    const sessionId = props.sessionId || store.splitSessionId;
    return h(
      "div",
      { className: "am-dock am-root" },
      h(ToastStack),
      h(RightPaneSwarm, { sessionId })
    );
  }
  __name(RightPaneConversation, "RightPaneConversation");
  function ComposerAgentSwitch(props) {
    const sessionId = props.sessionId;
    const rootRef = React.useRef(null);
    const [adapters, currentTarget, wsMode] = useMeshStore(
      (s) => [
        s.adapters,
        sessionId ? s.targetFor(sessionId) : "dsh",
        sessionId ? s.getWorkspaceMode(sessionId) : "inherit"
      ]
    );
    const blank = props.useSession ? props.useSession((snapshot2) => snapshot2.blank) : true;
    const [compact, setCompact] = React.useState(false);
    (React.useLayoutEffect ?? React.useEffect)(() => {
      const card = composerBox(rootRef.current);
      if (!card) return;
      const sync = /* @__PURE__ */ __name(() => setCompact(card.getBoundingClientRect().width <= 760), "sync");
      sync();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(sync);
      observer.observe(card);
      return () => observer.disconnect();
    }, [sessionId]);
    if (!sessionId) return null;
    const pickAgent = /* @__PURE__ */ __name((adapterId, origin) => {
      if (adapterId === "dsh") {
        void store.setTarget(sessionId, "dsh");
        return;
      }
      const draft = readComposerDraft(origin || rootRef.current);
      if (draft.trim()) store.composerDrafts.set(sessionId, draft);
      const bar = readComposerBar(origin || rootRef.current);
      if (bar) store.heroAnchors.set(sessionId, bar);
      if (blank && store.messageCount(sessionId) === 0) {
        void store.setTarget(sessionId, adapterId);
        return;
      }
      void startConversation({
        adapterId,
        baseSessionId: sessionId,
        workspaceMode: wsMode,
        draft
      });
    }, "pickAgent");
    const startQuickSwarm = /* @__PURE__ */ __name(async () => {
      const ready = adapters.filter((a) => a.found && a.enabled);
      const preferred = ready.find((a) => a.id === currentTarget) || ready.find((a) => a.id === "dsh") || ready[0];
      if (!preferred) {
        store.showError(tr("chat.srcEnterSwarm"), tr("chat.noAgentCheckSettings"), { level: "warning" });
        return;
      }
      if (blank && store.messageCount(sessionId) === 0) {
        const draft = readComposerDraft(rootRef.current);
        if (draft.trim()) store.composerDrafts.set(sessionId, draft);
        store.setSwarmDraft(sessionId, { active: true });
        await store.setTarget(sessionId, preferred.id, { takeover: true });
        return;
      }
      const createdId = await startConversation({
        adapterId: preferred.id,
        baseSessionId: sessionId,
        workspaceMode: "inherit"
      });
      if (createdId) {
        store.setSwarmDraft(createdId, { active: true });
      }
    }, "startQuickSwarm");
    return h(
      "span",
      { className: "am-inline-tools", ref: rootRef, "data-compact": compact },
      h(AgentSwitch, {
        current: currentTarget,
        onPick: pickAgent,
        openDirection: "up"
      }),
      h(
        "button",
        {
          type: "button",
          className: "am-tool-btn",
          title: tr("chat.enterSwarmTitle"),
          "aria-label": tr("swarm.purposeSwarmLabel"),
          onClick: /* @__PURE__ */ __name(() => void startQuickSwarm(), "onClick")
        },
        h(SwarmIcon, {}),
        compact ? null : tr("chat.swarmButton")
      ),
      h(WorktreeToggle, {
        mode: wsMode,
        onChange: /* @__PURE__ */ __name((mode) => {
          if (mode === "inherit" || mode === "worktree") store.setWorkspaceMode(sessionId, mode);
        }, "onChange")
      })
    );
  }
  __name(ComposerAgentSwitch, "ComposerAgentSwitch");

  // packages/dsh-plugin-agent-mesh/ui/src/actions.ts
  var takeoverDispose = null;
  var takeoverSignature = "";
  var warnedMissingStatus = false;
  function resetTakeover() {
    takeoverDispose?.();
    takeoverDispose = null;
    takeoverSignature = "";
  }
  __name(resetTakeover, "resetTakeover");
  function resolveSessionCwd(ctx, sessionId) {
    try {
      const sessionsSvc = ctx?.get?.("sessions");
      const snap = sessionsSvc?.list?.getSnapshot?.();
      const targetId = sessionId || snap?.current;
      if (targetId && snap?.byId?.[targetId]?.cwd) {
        return snap.byId[targetId].cwd;
      }
      const wsSvc = ctx?.get?.("workspaces");
      const wsSnap = wsSvc?.list?.getSnapshot?.();
      if (targetId && Array.isArray(wsSnap?.items)) {
        const hit = wsSnap.items.find(
          (w) => Array.isArray(w.sessionIds) && w.sessionIds.includes(targetId)
        );
        if (hit?.path) return hit.path;
      }
      if (Array.isArray(wsSnap?.items) && wsSnap.items[0]?.path) {
        return wsSnap.items[0].path;
      }
    } catch (error) {
      console.warn("[agent-mesh] could not resolve session cwd:", error);
    }
    return store.settings?.defaultCwd || "";
  }
  __name(resolveSessionCwd, "resolveSessionCwd");
  var NEW_DSH_SESSION_GRACE_MS = 1e4;
  function markDshSessionTouched(dshSessionId) {
    if (!dshSessionId || dshSessionId === "__hero__") return;
    store.recentlyCreatedDshIds.set(dshSessionId, Date.now());
  }
  __name(markDshSessionTouched, "markDshSessionTouched");
  function isRecentlyCreatedDshSession(dshSessionId) {
    const ts = store.recentlyCreatedDshIds.get(dshSessionId);
    if (!ts) return false;
    if (Date.now() - ts > NEW_DSH_SESSION_GRACE_MS) {
      store.recentlyCreatedDshIds.delete(dshSessionId);
      return false;
    }
    return true;
  }
  __name(isRecentlyCreatedDshSession, "isRecentlyCreatedDshSession");
  function getArchivedDshSessionIds() {
    try {
      const ids = getWorkspacesService()?.list?.getSnapshot?.()?.archivedSessionIds;
      if (Array.isArray(ids) && ids.length > 0) return new Set(ids);
    } catch (error) {
      console.warn("[agent-mesh] could not read archived sessions:", error);
    }
    return /* @__PURE__ */ new Set();
  }
  __name(getArchivedDshSessionIds, "getArchivedDshSessionIds");
  function isDshSessionArchived(dshSessionId, listSnap, archivedIds) {
    if (!dshSessionId) return false;
    const set = archivedIds || getArchivedDshSessionIds();
    if (set.has(dshSessionId)) return true;
    const row2 = listSnap?.byId?.[dshSessionId];
    return Boolean(row2 && (row2.archived || row2.archivedAt));
  }
  __name(isDshSessionArchived, "isDshSessionArchived");
  function isDshSessionOpenable(dshSessionId, listSnap, archivedIds) {
    if (!dshSessionId || dshSessionId === "__hero__") return false;
    const snap = listSnap || getSessionsService()?.list?.getSnapshot?.();
    if (isDshSessionArchived(dshSessionId, snap, archivedIds)) return false;
    if (snap && snap.phase === "ready") {
      return Boolean(snap.byId?.[dshSessionId]);
    }
    return true;
  }
  __name(isDshSessionOpenable, "isDshSessionOpenable");
  function collectAcpSessionsForDsh(dshSessionId) {
    const ids = /* @__PURE__ */ new Set();
    const binding = store.bindings[dshSessionId];
    if (binding?.acpSessionId) ids.add(binding.acpSessionId);
    const prefix = `${dshSessionId}:`;
    for (const [pair, acpId] of store.boundSessionByPair.entries()) {
      if (pair.startsWith(prefix) && acpId) ids.add(acpId);
    }
    return [...ids];
  }
  __name(collectAcpSessionsForDsh, "collectAcpSessionsForDsh");
  function clearBoundPairsForDsh(dshSessionId) {
    const prefix = `${dshSessionId}:`;
    for (const pair of [...store.boundSessionByPair.keys()]) {
      if (pair.startsWith(prefix)) store.boundSessionByPair.delete(pair);
    }
  }
  __name(clearBoundPairsForDsh, "clearBoundPairsForDsh");
  async function clearBindingAcpSession(dshSessionId, binding) {
    if (!dshSessionId || !binding?.adapterId || !binding.acpSessionId) return;
    if (store.clearingBindingIds.has(dshSessionId)) return;
    store.clearingBindingIds.add(dshSessionId);
    try {
      await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
        method: "POST",
        body: JSON.stringify({
          adapterId: binding.adapterId,
          acpSessionId: ""
        })
      });
      if (store.bindings[dshSessionId]) {
        const next = { ...store.bindings[dshSessionId] };
        delete next.acpSessionId;
        store.bindings = { ...store.bindings, [dshSessionId]: next };
      }
    } catch (error) {
      store.reportError(tr("chat.srcUpdateArchivedBinding"), error, {
        retry: /* @__PURE__ */ __name(() => clearBindingAcpSession(dshSessionId, binding), "retry")
      });
    } finally {
      store.clearingBindingIds.delete(dshSessionId);
    }
  }
  __name(clearBindingAcpSession, "clearBindingAcpSession");
  async function closeAcpSessionSafe(acpSessionId, options = {}) {
    if (!acpSessionId || store.closingSessionIds.has(acpSessionId)) return;
    store.closingSessionIds.add(acpSessionId);
    try {
      const dependentSwarms = store.swarms.filter(
        (entry) => entry?.coordinatorSessionId === acpSessionId && entry?.swarm?.id
      );
      for (const entry of dependentSwarms) {
        const swarmId = entry.swarm.id;
        if (store.closingSwarmIds.has(swarmId)) continue;
        store.closingSwarmIds.add(swarmId);
        try {
          await store.swarmAction(swarmId, "/hibernate", {});
          store.swarms = store.swarms.filter((item) => item.swarm.id !== swarmId);
        } finally {
          store.closingSwarmIds.delete(swarmId);
        }
      }
      await closeAcpSession(acpSessionId, dependentSwarms.length ? { worktree: false } : options);
      store.clearBoundSession(acpSessionId);
      store.activityBySession.delete(acpSessionId);
      store.patchSession(acpSessionId, { status: "closed" });
      store.notify();
    } finally {
      store.closingSessionIds.delete(acpSessionId);
    }
  }
  __name(closeAcpSessionSafe, "closeAcpSessionSafe");
  function pruneDeadBindings() {
    const sessions = getSessionsService();
    const snap = sessions?.list?.getSnapshot?.();
    const archivedIds = getArchivedDshSessionIds();
    const ready = Boolean(snap && snap.phase === "ready");
    if (!ready && archivedIds.size === 0) return;
    const byId = snap?.byId || {};
    const candidateIds = /* @__PURE__ */ new Set([
      ...store.externalIds(),
      ...Object.keys(store.bindings || {})
    ]);
    let changed = false;
    for (const id of candidateIds) {
      if (!id || id === "__hero__") continue;
      const binding = store.bindings[id];
      const acpIds = collectAcpSessionsForDsh(id);
      if (isDshSessionArchived(id, snap, archivedIds)) {
        store.nudgedIds.delete(id);
        const liveIds = acpIds.filter((acpId) => {
          if (!store.sessionsLoaded) return true;
          const view = store.sessions.find((v) => v.session?.id === acpId);
          return Boolean(view && view.session?.status !== "closed");
        });
        if (liveIds.length > 0 || binding?.acpSessionId) {
          clearBoundPairsForDsh(id);
          changed = true;
          for (const acpId of liveIds) {
            const close = /* @__PURE__ */ __name(() => closeAcpSessionSafe(acpId, { worktree: false }), "close");
            void close().catch((error) => store.reportError(tr("chat.srcCleanArchived"), error, { retry: close }));
          }
          if (binding?.acpSessionId) {
            void clearBindingAcpSession(id, binding);
          }
        }
        continue;
      }
      if (!ready) continue;
      if (byId[id]) {
        store.seenInList.add(id);
        store.recentlyCreatedDshIds.delete(id);
        continue;
      }
      if (!store.seenInList.has(id) && isRecentlyCreatedDshSession(id)) continue;
      store.seenInList.delete(id);
      store.recentlyCreatedDshIds.delete(id);
      store.nudgedIds.delete(id);
      store.targetBySession.delete(id);
      clearBoundPairsForDsh(id);
      changed = true;
      for (const acpId of acpIds) {
        const view = store.sessions.find((v) => v.session?.id === acpId);
        if (!store.sessionsLoaded || view && view.session?.status !== "closed") {
          const close = /* @__PURE__ */ __name(() => closeAcpSessionSafe(acpId, {
            worktree: Boolean(view?.worktree) || binding?.workspaceMode === "worktree"
          }), "close");
          void close().catch((error) => store.reportError(tr("chat.srcCleanDeleted"), error, { retry: close }));
        }
      }
      if (binding && !store.deletingBindingIds.has(id)) {
        store.deletingBindingIds.add(id);
        void deleteBinding(id).catch((error) => store.reportError(tr("common.sourceUnbind"), error, { retry: /* @__PURE__ */ __name(() => deleteBinding(id), "retry") })).finally(() => store.deletingBindingIds.delete(id));
      }
    }
    if (changed) {
      syncTakeover();
      store.scheduleNotify();
    }
  }
  __name(pruneDeadBindings, "pruneDeadBindings");
  function keepRowsVisible() {
    const sessions = getSessionsService();
    if (!sessions?.handleSessionStatus) {
      if (!warnedMissingStatus) {
        warnedMissingStatus = true;
        console.warn("[agent-mesh] sessions.handleSessionStatus unavailable; bound rows stay hidden");
      }
      return;
    }
    const snap = sessions.list?.getSnapshot?.();
    const byId = snap?.byId || {};
    const archivedIds = getArchivedDshSessionIds();
    for (const id of store.externalIds()) {
      if (store.nudgedIds.has(id)) continue;
      if (isDshSessionArchived(id, snap, archivedIds)) continue;
      const row2 = byId[id];
      if (!row2) continue;
      if (store.messageCount(id) === 0) continue;
      store.nudgedIds.add(id);
      try {
        sessions.handleSessionStatus(id, true);
        sessions.handleSessionStatus(id, false);
      } catch (error) {
        console.warn("[agent-mesh] could not mark bound session row:", error);
      }
      const bindingTitle = store.bindings[id]?.title;
      if (bindingTitle && !row2.title) void renameDshSession(id, bindingTitle);
    }
  }
  __name(keepRowsVisible, "keepRowsVisible");
  function syncTakeover() {
    const ids = store.externalIds();
    const signature = ids.slice().sort().join("|");
    if (signature === takeoverSignature) return;
    takeoverSignature = signature;
    takeoverDispose?.();
    takeoverDispose = null;
    if (ids.length === 0 || !appCtx?.slots?.register) return;
    takeoverDispose = appCtx.slots.register(
      {
        name: "conversation.composer",
        select: /* @__PURE__ */ __name((owner) => owner && !owner.pendingInteraction && owner.sessionId && store.isExternal(owner.sessionId) ? { sessionId: owner.sessionId } : null, "select")
      },
      MeshConversation
    );
  }
  __name(syncTakeover, "syncTakeover");
  async function renameDshSession(sessionId, title) {
    const sessions = appCtx?.get?.("sessions");
    if (!sessions || !title) return;
    try {
      if (sessions.using) {
        await sessions.using(
          sessionId,
          { source: "agent-mesh" },
          (reference) => reference.binding.session.rename(title)
        );
        return;
      }
      const binding = sessions.binding?.(sessionId);
      await binding?.session?.rename?.(title);
    } catch (error) {
      console.warn("[agent-mesh] rename failed:", error);
    }
  }
  __name(renameDshSession, "renameDshSession");
  function openDshSession(sessionId, options = {}) {
    if (!sessionId) return false;
    try {
      if (options.adapterId) {
        store.targetBySession.set(sessionId, options.adapterId);
        if (options.acpSessionId) {
          store.boundSessionByPair.set(`${sessionId}:${options.adapterId}`, options.acpSessionId);
        }
        syncTakeover();
        store.notify();
      }
      const uiWorkspace = getUiWorkspaceService();
      const layout = getLayoutService();
      let opened = false;
      if (typeof uiWorkspace?.openSession === "function") {
        uiWorkspace.openSession(sessionId);
        opened = true;
      } else {
        const sessions = getSessionsService();
        if (typeof sessions?.openSession === "function") {
          sessions.openSession(sessionId);
          opened = true;
        } else if (typeof sessions?.select === "function") {
          sessions.select(sessionId);
          opened = true;
        }
      }
      if (typeof layout?.selectPanel === "function") {
        layout.selectPanel(null);
      }
      if (!opened) {
        store.showError(tr("chat.srcOpenLinked"), tr("chat.openLinkedNoNav"));
        return false;
      }
      if (typeof requestAnimationFrame === "function" && typeof document !== "undefined") {
        requestAnimationFrame(() => {
          const input = document.querySelector(".am-mesh .am-editor, .am-mesh .am-textarea");
          input?.focus?.();
        });
      }
      return true;
    } catch (error) {
      console.warn("[agent-mesh] open session failed:", error);
      store.reportError(tr("chat.srcOpenLinked"), error, { retry: /* @__PURE__ */ __name(() => openDshSession(sessionId, options), "retry") });
      return false;
    }
  }
  __name(openDshSession, "openDshSession");
  async function createDshSession(cwd) {
    const sessions = appCtx?.get?.("sessions");
    if (!sessions?.create) return null;
    const workspaces = appCtx?.get?.("workspaces")?.list?.getSnapshot?.();
    const match = Array.isArray(workspaces?.items) ? workspaces.items.find((w) => w.path && cwd && w.path.toLowerCase() === cwd.toLowerCase()) : void 0;
    const created = match?.workspaceId ? await sessions.create({ workspaceId: match.workspaceId }) : await sessions.create(cwd ? { cwd } : {});
    if (typeof created === "string" && created) markDshSessionTouched(created);
    return created;
  }
  __name(createDshSession, "createDshSession");
  var bindingWrites = /* @__PURE__ */ new Map();
  async function writeBinding(dshSessionId, adapterId, extra) {
    const pair = `${dshSessionId}:${adapterId}`;
    const { replaceMessages, metadataOnly, ...restExtra } = extra || {};
    const msgs = (metadataOnly ? [] : store.messagesByPair.get(pair) || []).map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      ...m.cursorId ? { cursorId: m.cursorId } : {},
      ...m.toolCallId ? { toolCallId: m.toolCallId } : {},
      ...m.status ? { status: m.status } : {},
      ...m.kind ? { kind: m.kind } : {}
    }));
    try {
      await apiJson(`/agent-mesh/api/bindings/${encodeURIComponent(dshSessionId)}`, {
        method: "POST",
        body: JSON.stringify({
          adapterId,
          // Omit an empty transcript unless an explicit rewind truncated it to empty: the server
          // merges, so a page that has not restored its history yet never wipes saved messages.
          ...msgs.length > 0 || replaceMessages ? { messages: msgs } : {},
          ...restExtra
        })
      });
    } catch (error) {
      store.reportError(tr("chat.srcSaveBinding"), error, {
        retry: /* @__PURE__ */ __name(() => persistBinding(dshSessionId, adapterId, extra), "retry")
      });
      return;
    }
    store.clearErrors(tr("chat.srcSaveBinding"));
  }
  __name(writeBinding, "writeBinding");
  function persistBinding(dshSessionId, adapterId, extra) {
    if (!dshSessionId || dshSessionId === "__hero__") return Promise.resolve();
    const previous = (bindingWrites.get(dshSessionId) || Promise.resolve()).catch(() => void 0);
    const next = previous.then(() => writeBinding(dshSessionId, adapterId, extra));
    bindingWrites.set(dshSessionId, next);
    return next.finally(() => {
      if (bindingWrites.get(dshSessionId) === next) bindingWrites.delete(dshSessionId);
    });
  }
  __name(persistBinding, "persistBinding");
  async function startConversation(options) {
    const { adapterId, baseSessionId, workspaceMode, workspaceId } = options;
    let cwd = options.cwd || "";
    let sessionId = null;
    try {
      if (workspaceId) {
        const items = appCtx?.get?.("workspaces")?.list?.getSnapshot?.()?.items || [];
        const workspace = items.find((w) => w.workspaceId === workspaceId);
        cwd = workspace?.path || cwd;
        sessionId = await appCtx.get("sessions").create({ workspaceId });
      } else {
        cwd = resolveSessionCwd(appCtx, baseSessionId);
        sessionId = await createDshSession(cwd);
      }
    } catch (error) {
      console.warn("[agent-mesh] create session failed:", error);
    }
    if (!sessionId) return null;
    const mode = workspaceMode || store.settings?.defaultWorkspaceMode || "inherit";
    store.workspaceModeByKey.set(sessionId, mode);
    store.targetBySession.set(sessionId, adapterId);
    if (options.draft) store.composerDrafts.set(sessionId, options.draft);
    syncTakeover();
    store.notify();
    openDshSession(sessionId);
    if (mode === "inherit") store.prewarmAgent(adapterId, cwd);
    await persistBinding(sessionId, adapterId, {
      title: displayAdapterName(adapterId),
      cwd,
      workspaceMode: mode
    });
    await renameDshSession(sessionId, displayAdapterName(adapterId));
    if (store.sseState !== "open") await store.refreshState();
    return sessionId;
  }
  __name(startConversation, "startConversation");
  async function sendToExternalAgent(opts) {
    const { sessionKey, adapterId, prompt, cwd, content, attachments } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    if (store.busyPairs.has(pair)) return false;
    if (!store.transcriptReady(sessionKey, adapterId) && !await store.restoreBeforeSend(sessionKey, adapterId)) {
      store.showError(tr("chat.srcSendMessage"), tr("chat.historyNotRestored"), { level: "warning" });
      return false;
    }
    const rawBoundSessionId = store.boundSessionByPair.get(pair);
    const rawBoundView = rawBoundSessionId ? store.sessions.find((v) => v.session?.id === rawBoundSessionId) : null;
    const boundSessionId = rawBoundSessionId && rawBoundView?.session?.status === "closed" ? void 0 : rawBoundSessionId;
    const wsMode = store.getWorkspaceMode(sessionKey);
    const adapter = store.adapters.find((a) => a.id === adapterId);
    const modelId = store.selectedModelByPair.get(pair) || adapter?.defaultModelId;
    const reasoningEffort = store.selectedEffortByPair.get(pair) || adapter?.defaultReasoningEffort;
    const modeId = store.selectedModeByPair.get(pair) || adapter?.defaultModeId;
    const permissionPolicy = store.selectedPermissionByPair.get(pair) || adapter?.permissionPolicy || store.settings?.defaultPermissionPolicy;
    if (store.busyPairs.has(pair)) return false;
    store.busyPairs.add(pair);
    store.appendMessage(pair, {
      role: "user",
      text: prompt,
      ...attachments && attachments.length ? { attachments } : {}
    });
    const bindingReady = persistBinding(sessionKey, adapterId);
    const firstTitle = prompt.replace(/\s+/g, " ").trim().slice(0, 28) || displayAdapterName(adapterId);
    const startedAt = Date.now();
    let replyChars = 0;
    try {
      await bindingReady;
      const data = await apiJson("/agent-mesh/api/ask", {
        method: "POST",
        body: JSON.stringify({
          adapterId,
          prompt,
          ...content && content.length ? { content } : {},
          cwd: cwd || void 0,
          dshSessionId: sessionKey === "__hero__" ? void 0 : sessionKey,
          sessionId: boundSessionId || void 0,
          workspaceMode: boundSessionId ? void 0 : wsMode,
          modelId: modelId || void 0,
          reasoningEffort: reasoningEffort || void 0,
          modeId: modeId || void 0,
          permissionPolicy: permissionPolicy || void 0,
          // Lets the stop button reach this turn before its session id comes back.
          requestKey: pair
        })
      });
      if (data.error) throw new Error(data.error);
      store.clearErrors(tr("chat.srcSendMessage"));
      if (data.sessionId) {
        store.clearBoundSession(data.sessionId);
        store.boundSessionByPair.set(pair, data.sessionId);
      }
      if (data.turn?.usage) {
        store.tokenTotalsByPair.set(pair, data.turn.usage);
      }
      const list = store.messagesByPair.get(pair) || [];
      const hasStreamedReply = list.some((m) => m.role === "assistant" && m.streaming);
      store.messagesByPair.set(
        pair,
        list.map((m) => m.streaming ? { ...m, streaming: false } : m)
      );
      if (!hasStreamedReply && data.turn?.text) {
        store.appendMessage(pair, { role: "assistant", text: data.turn.text });
      }
      replyChars = (data.turn?.text || "").length;
      const existingTitle = store.bindings[sessionKey]?.title;
      const isFirstTurn = (store.messagesByPair.get(pair) || []).filter((m) => m.role === "user").length <= 1;
      const title = isFirstTurn ? firstTitle : existingTitle || firstTitle;
      await persistBinding(sessionKey, adapterId, {
        acpSessionId: data.sessionId,
        title,
        cwd: data.cwd || cwd || "",
        workspaceMode: data.workspaceMode || wsMode,
        modelId,
        reasoningEffort,
        modeId,
        permissionPolicy
      });
      if (isFirstTurn) await renameDshSession(sessionKey, title);
      if (store.sseState !== "open") await store.refreshState();
    } catch (err) {
      store.appendMessage(pair, {
        role: "error",
        text: describeError(err, tr("chat.sendFailed"))
      });
      void persistBinding(sessionKey, adapterId);
    } finally {
      store.busyPairs.delete(pair);
      const prev = store.statsByPair.get(pair) || { turns: 0, sentChars: 0, recvChars: 0, lastMs: 0 };
      store.bumpStats(pair, {
        turns: prev.turns + 1,
        sentChars: prev.sentChars + prompt.length,
        recvChars: prev.recvChars + replyChars,
        lastMs: Date.now() - startedAt
      });
      void flushQueue(sessionKey, adapterId, cwd);
    }
    return true;
  }
  __name(sendToExternalAgent, "sendToExternalAgent");
  async function flushQueue(sessionKey, adapterId, cwd) {
    const pair = `${sessionKey}:${adapterId}`;
    if (store.busyPairs.has(pair)) return;
    const queue = store.queueByPair.get(pair) || [];
    if (queue.length === 0) return;
    const [next, ...rest] = queue;
    store.queueByPair.set(pair, rest);
    store.notify();
    await sendToExternalAgent({
      sessionKey,
      adapterId,
      prompt: next.text,
      content: next.content,
      attachments: next.attachments,
      cwd
    });
  }
  __name(flushQueue, "flushQueue");
  async function interjectMessage(opts) {
    const { sessionKey, adapterId, cwd, prompt, content, attachments } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    const rawBoundSessionId = store.boundSessionByPair.get(pair);
    const rawBoundView = rawBoundSessionId ? store.sessions.find((v) => v.session?.id === rawBoundSessionId) : null;
    const boundSessionId = rawBoundSessionId && rawBoundView?.session?.status === "closed" ? void 0 : rawBoundSessionId;
    const adapter = store.adapters.find((a) => a.id === adapterId);
    if (boundSessionId && sessionSupportsNativeSteering(rawBoundView, adapter)) {
      try {
        const steered = await steerSession(boundSessionId, {
          prompt,
          ...content && content.length > 0 ? { content } : {},
          idleBehavior: "promptRequired"
        });
        if (steered.outcome === "injected" || steered.outcome === "startedNewTurn") {
          store.appendMessage(pair, {
            role: "user",
            text: prompt,
            ...attachments && attachments.length ? { attachments } : {}
          });
          void persistBinding(sessionKey, adapterId);
          return true;
        }
        if (steered.outcome === "promptRequired" && !store.busyPairs.has(pair)) {
          return sendToExternalAgent({ sessionKey, adapterId, prompt, content, attachments, cwd });
        }
      } catch (error) {
        store.reportError(tr("chat.srcSteer"), error);
        return false;
      }
    }
    try {
      await cancelAsk(pair);
    } catch (error) {
      console.warn("[agent-mesh] cancelAsk before interject failed:", error);
    }
    if (boundSessionId) {
      try {
        await cancelSession(boundSessionId);
      } catch (error) {
        store.reportError(tr("chat.srcInterrupt"), error);
      }
    }
    for (let attempt = 0; attempt < 40 && store.busyPairs.has(pair); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    if (store.busyPairs.has(pair)) {
      return false;
    }
    return sendToExternalAgent({
      sessionKey,
      adapterId,
      prompt,
      content,
      attachments,
      cwd
    });
  }
  __name(interjectMessage, "interjectMessage");
  async function steerQueuedItem(opts) {
    const { sessionKey, adapterId, cwd, itemId } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    const queue = store.queueByPair.get(pair) || [];
    const item = queue.find((entry) => entry.id === itemId);
    if (!item) return;
    store.queueByPair.set(
      pair,
      queue.filter((entry) => entry.id !== itemId)
    );
    store.notify();
    const delivered = await interjectMessage({
      sessionKey,
      adapterId,
      cwd,
      prompt: item.text,
      content: item.content,
      attachments: item.attachments
    });
    if (!delivered) {
      store.queueByPair.set(pair, [item, ...store.queueByPair.get(pair) || []]);
      store.notify();
    }
  }
  __name(steerQueuedItem, "steerQueuedItem");
  async function rewindConversationToMessage(opts) {
    const { sessionKey, adapterId, messageId, cursorId } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    if (store.busyPairs.has(pair)) {
      store.showError(tr("chat.srcRewind"), tr("chat.rewindWhileRunning"), { level: "warning" });
      return null;
    }
    const boundSessionId = store.boundSessionByPair.get(pair);
    if (!boundSessionId) {
      store.showError(tr("chat.srcRewind"), tr("chat.rewindNoSession"), { level: "warning" });
      return null;
    }
    const list = store.messagesByPair.get(pair) || [];
    const { kept, target } = sliceMessagesBefore(list, messageId);
    if (!target) return null;
    try {
      const res = await rewindSession(boundSessionId, cursorId);
      if (res?.session) {
        store.mergeSessionView(res.session);
      }
      store.messagesByPair.set(pair, kept);
      store.planByPair.delete(pair);
      store.noticesByPair.delete(pair);
      store.notify();
      await persistBinding(sessionKey, adapterId, { replaceMessages: true });
      store.clearErrors(tr("chat.srcRewind"));
      return target.text || "";
    } catch (error) {
      store.reportError(tr("chat.srcRewind"), error);
      return null;
    }
  }
  __name(rewindConversationToMessage, "rewindConversationToMessage");
  async function forkConversation(opts) {
    const { sessionKey, adapterId, cwd, cursorId } = opts;
    const pair = `${sessionKey}:${adapterId}`;
    if (store.busyPairs.has(pair)) {
      store.showError(tr("chat.srcFork"), tr("chat.forkWhileRunning"), { level: "warning" });
      return null;
    }
    const boundSessionId = store.boundSessionByPair.get(pair);
    if (!boundSessionId) {
      store.showError(tr("chat.srcFork"), tr("chat.forkNoSession"), { level: "warning" });
      return null;
    }
    try {
      const forked = await forkSession(boundSessionId, cursorId ? { cursorId } : {});
      const newSessionView = forked.session;
      if (!newSessionView?.session?.id) {
        store.showError(tr("chat.srcFork"), tr("chat.forkNoNewSession"));
        return null;
      }
      const newDshId = await createDshSession(cwd);
      if (!newDshId) {
        store.showError(tr("chat.srcFork"), tr("chat.forkWindowFailed"));
        return null;
      }
      const newPair = `${newDshId}:${adapterId}`;
      const sourceMessages = (store.messagesByPair.get(pair) || []).map((m) => ({ ...m }));
      store.mergeSessionView(newSessionView);
      store.workspaceModeByKey.set(newDshId, newSessionView.workspaceMode || "inherit");
      store.targetBySession.set(newDshId, adapterId);
      store.boundSessionByPair.set(newPair, newSessionView.session.id);
      if (sourceMessages.length > 0) {
        store.messagesByPair.set(newPair, sourceMessages);
      }
      syncTakeover();
      store.notify();
      openDshSession(newDshId, { adapterId, acpSessionId: newSessionView.session.id });
      const title = tr("chat.forkTitle", { title: store.bindings[sessionKey]?.title || displayAdapterName(adapterId) });
      await persistBinding(newDshId, adapterId, {
        acpSessionId: newSessionView.session.id,
        title,
        cwd: newSessionView.session.cwd || cwd,
        workspaceMode: newSessionView.workspaceMode || "inherit",
        replaceMessages: true
      });
      await renameDshSession(newDshId, title);
      store.clearErrors(tr("chat.srcFork"));
      return newDshId;
    } catch (error) {
      store.reportError(tr("chat.srcFork"), error, { retry: /* @__PURE__ */ __name(() => forkConversation(opts), "retry") });
      return null;
    }
  }
  __name(forkConversation, "forkConversation");
  function openRightPane(options = {}) {
    store.setRightPaneState(options);
    const dshSessionId = options.dshSessionId || store.splitSessionId || getSessionsService()?.list?.getSnapshot?.()?.current || "";
    const params = {
      ...dshSessionId ? { dshSessionId } : {},
      ...options.swarmId ? { swarmId: options.swarmId } : {},
      ...options.mode ? { mode: options.mode } : {}
    };
    const betterSidebar = getBetterSidebarService();
    const right = getSidebarRightService();
    let attempted = false;
    let lastError = null;
    const betterEnabled = typeof betterSidebar?.isTabEnabled !== "function" || betterSidebar.isTabEnabled("agent-mesh");
    if (betterEnabled && typeof betterSidebar?.openTab === "function") {
      attempted = true;
      try {
        betterSidebar.openTab(
          { type: "agent-mesh", id: "agent-mesh", title: tr("swarm.boardTitle") },
          dshSessionId ? { sessionId: dshSessionId } : void 0
        );
        return "";
      } catch (error) {
        lastError = error;
        console.warn("[agent-mesh] betterSidebar.openTab failed, falling back:", error);
      }
    }
    if (typeof right?.openTab === "function") {
      attempted = true;
      try {
        right.openTab(RIGHT_TAB_ID, { params });
        return "";
      } catch (error) {
        lastError = error;
        console.warn("[agent-mesh] sidebarRight.openTab failed, falling back:", error);
      }
    }
    if (dshSessionId && typeof right?.openTabIn === "function") {
      attempted = true;
      try {
        right.openTabIn(dshSessionId, RIGHT_TAB_ID, { params });
        return "";
      } catch (error) {
        lastError = error;
        console.warn("[agent-mesh] sidebarRight.openTabIn failed:", error);
      }
    }
    if (attempted) return describeError(lastError, tr("chat.openRightPaneFailed"));
    return tr("chat.noRightPane");
  }
  __name(openRightPane, "openRightPane");
  function openBoardPage() {
    const layout = getLayoutService();
    if (typeof layout?.selectPanel !== "function") return false;
    try {
      layout.selectPanel(BOARD_PANEL_KEY);
      return true;
    } catch (error) {
      store.reportError(tr("chat.srcOpenSwarmPage"), error, { retry: /* @__PURE__ */ __name(() => openBoardPage(), "retry") });
      return false;
    }
  }
  __name(openBoardPage, "openBoardPage");

  // packages/dsh-plugin-agent-mesh/ui/src/components/quota.ts
  var QUOTA_STATUS_BADGES = {
    limited: { tone: "err", get label() {
      return tr("quota.stateExhausted");
    } },
    unauthenticated: { tone: "warn", get label() {
      return tr("quota.stateNotLoggedIn");
    } },
    unavailable: { tone: "warn", get label() {
      return tr("quota.stateUnavailable");
    } },
    error: { tone: "err", get label() {
      return tr("quota.stateQueryFailed");
    } }
  };
  function formatLocalTimestamp(iso) {
    if (!iso) return "";
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      return new Date(ms).toLocaleString();
    } catch {
      return iso;
    }
  }
  __name(formatLocalTimestamp, "formatLocalTimestamp");
  function formatCreditsLine(credits) {
    if (!credits) return "";
    if (credits.unlimited) return tr("quota.creditsUnlimited");
    if (credits.hasCredits) {
      return credits.balance ? tr("quota.creditsBalance", { balance: credits.balance }) : tr("quota.creditsAvailable");
    }
    return credits.balance ? tr("quota.creditsNoneWithBalance", { balance: credits.balance }) : tr("quota.creditsNone");
  }
  __name(formatCreditsLine, "formatCreditsLine");
  function AdapterQuotaSummary(props) {
    const { adapter } = props;
    if (!adapter.found) return null;
    const refreshing = isQuotaRefreshing(adapter.id);
    const quota3 = adapter.quota;
    if (adapter.quotaSupport === "unsupported") {
      return h(
        "div",
        { className: "am-quota-card", "data-state": "unsupported" },
        h("span", { className: "am-quota-note" }, tr("quota.cliNoReadOnlyQuery"))
      );
    }
    if (!quota3) {
      const cachedTier = adapter.capabilities?.accountTier;
      return h(
        "div",
        { className: "am-quota-card", "data-state": refreshing ? "loading" : "empty" },
        cachedTier ? h(
          "div",
          { className: "am-quota-head" },
          h("span", { className: "am-quota-plan" }, cachedTier)
        ) : null,
        h(
          "span",
          { className: "am-quota-note" },
          refreshing ? tr("quota.refreshingQuota") : tr("quota.quotaNotRefreshed")
        )
      );
    }
    const plan = quota3.plan || adapter.capabilities?.accountTier;
    const badge = QUOTA_STATUS_BADGES[quota3.status];
    const fetchedAgo = formatQuotaFetchedAgo(quota3.fetchedAt);
    const groups = quota3.groups || [];
    const multiGroup = groups.length > 1;
    const rows = groups.flatMap(
      (group) => group.buckets.map((bucket) => ({ group, bucket }))
    );
    const noteTone = quota3.status === "error" ? "err" : quota3.status === "unauthenticated" || quota3.status === "unavailable" ? "warn" : "muted";
    return h(
      "div",
      { className: "am-quota-card", "data-state": quota3.status },
      plan || badge || fetchedAgo ? h(
        "div",
        { className: "am-quota-head" },
        h(
          "div",
          { className: "am-quota-head-left" },
          plan ? h("span", { className: "am-quota-plan", title: plan }, plan) : null,
          badge ? h(StatusPill, { tone: badge.tone, label: badge.label }) : null
        ),
        fetchedAgo ? h(
          "span",
          {
            className: "am-quota-time",
            title: tr("quota.lastRefreshed", { time: formatLocalTimestamp(quota3.fetchedAt) })
          },
          refreshing ? tr("quota.refreshing") : fetchedAgo
        ) : null
      ) : null,
      rows.length > 0 ? h(
        "div",
        { className: "am-quota-bars" },
        ...rows.map(({ group, bucket }) => {
          const tone = quotaTone(bucket.remainingPercent);
          const resetCountdown = formatQuotaResetCountdown(bucket.resetAt);
          const tipParts = [`${group.name} · ${bucket.label}`, tr("quota.remainingPercent", { percent: bucket.remainingPercent })];
          if (resetCountdown) tipParts.push(resetCountdown);
          return h(
            "div",
            {
              key: `${group.id}-${bucket.id}`,
              className: "am-quota-row",
              title: tipParts.join(" · ")
            },
            h(
              "span",
              { className: "am-quota-row-label" },
              formatCompactBucketLabel(group.name, bucket, multiGroup)
            ),
            h(
              "span",
              { className: "am-quota-bar" },
              h("span", {
                className: "am-quota-bar-fill",
                "data-tone": tone,
                style: { width: `${bucket.remainingPercent}%` }
              })
            ),
            h(
              "span",
              { className: "am-quota-pct", "data-tone": tone },
              `${bucket.remainingPercent}%`
            )
          );
        })
      ) : h(
        "div",
        { className: "am-quota-note", "data-tone": noteTone, title: quota3.note || void 0 },
        quota3.note || tr("quota.noBreakdown")
      ),
      rows.length > 0 && quota3.credits && (quota3.credits.hasCredits || quota3.credits.unlimited) ? h("div", { className: "am-quota-credits" }, formatCreditsLine(quota3.credits)) : null
    );
  }
  __name(AdapterQuotaSummary, "AdapterQuotaSummary");
  function AdapterQuotaDetails(props) {
    const s = useMeshStore();
    const { adapter } = props;
    const cfg = s.settings?.adapters?.[adapter.id];
    const isEnabled = cfg?.enabled !== void 0 ? Boolean(cfg.enabled) : adapter.enabled !== false;
    const refreshing = isQuotaRefreshing(adapter.id);
    const quota3 = adapter.quota;
    const unsupported = adapter.quotaSupport === "unsupported";
    const canRefresh = adapter.found && isEnabled && !unsupported;
    const plan = quota3?.plan || adapter.capabilities?.accountTier;
    const badge = quota3 ? QUOTA_STATUS_BADGES[quota3.status] : void 0;
    const creditsText = formatCreditsLine(quota3?.credits);
    return h(
      "div",
      { className: "am-quota-detail" },
      h(
        "div",
        { className: "am-quota-detail-head" },
        h(
          "div",
          { className: "am-quota-detail-title" },
          h("span", { className: "am-group-title", style: { margin: 0 } }, tr("quota.quotaAndPlan")),
          plan ? h("span", { className: "am-quota-plan" }, plan) : null,
          badge ? h(StatusPill, { tone: badge.tone, label: badge.label }) : null
        ),
        !unsupported ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: !canRefresh || refreshing,
            onClick: /* @__PURE__ */ __name(() => void refreshAdapterQuota(adapter.id), "onClick")
          },
          refreshing ? tr("quota.refreshing") : tr("quota.refreshQuota")
        ) : null
      ),
      quota3 ? h(
        "div",
        { className: "am-quota-detail-meta" },
        quota3.source ? h("span", null, tr("quota.source", { source: quota3.source })) : null,
        h(
          "span",
          null,
          tr("quota.refreshedAt", { time: formatLocalTimestamp(quota3.fetchedAt), ago: formatQuotaFetchedAgo(quota3.fetchedAt) })
        )
      ) : null,
      quota3 && quota3.groups.length > 0 ? h(
        "div",
        { className: "am-quota-groups" },
        ...quota3.groups.map(
          (group) => h(
            "div",
            { key: group.id, className: "am-quota-group" },
            h(
              "div",
              { className: "am-quota-group-head" },
              h("strong", null, group.name),
              group.description ? h("span", { className: "am-quota-group-desc" }, group.description) : null
            ),
            h(
              "div",
              { className: "am-quota-group-rows" },
              ...group.buckets.map((bucket) => {
                const tone = quotaTone(bucket.remainingPercent);
                const countdown = formatQuotaResetCountdown(bucket.resetAt);
                const resetLocal = formatLocalTimestamp(bucket.resetAt);
                return h(
                  "div",
                  { key: bucket.id, className: "am-quota-detail-row" },
                  h(
                    "div",
                    { className: "am-quota-detail-row-top" },
                    h("span", null, bucket.label),
                    h(
                      "span",
                      { className: "am-quota-pct", "data-tone": tone },
                      tr("quota.remainingUsed", { remaining: bucket.remainingPercent, used: bucket.usedPercent })
                    )
                  ),
                  h(
                    "div",
                    { className: "am-quota-bar wide" },
                    h("span", {
                      className: "am-quota-bar-fill",
                      "data-tone": tone,
                      style: { width: `${bucket.remainingPercent}%` }
                    })
                  ),
                  countdown ? h(
                    "div",
                    { className: "am-quota-reset" },
                    resetLocal ? `${countdown} · ${resetLocal}` : countdown
                  ) : null
                );
              })
            )
          )
        )
      ) : null,
      creditsText ? h("div", { className: "am-quota-credits" }, tr("quota.extraCredits", { credits: creditsText })) : null,
      unsupported ? h(
        "div",
        { className: "am-quota-note" },
        adapter.id === "minimax" ? tr("quota.minimaxNoQuota") : adapter.id === "dsh" ? tr("quota.dshNoQuota") : tr("quota.agentNoQuota")
      ) : !quota3 ? h(
        "div",
        { className: "am-quota-note" },
        adapter.found ? tr("quota.quotaHintRefresh") : tr("quota.cliMissingNoQuota")
      ) : quota3.note ? h(
        "div",
        {
          className: "am-quota-note",
          "data-tone": quota3.status === "error" ? "err" : quota3.status === "unauthenticated" || quota3.status === "unavailable" ? "warn" : "muted"
        },
        quota3.note
      ) : null
    );
  }
  __name(AdapterQuotaDetails, "AdapterQuotaDetails");

  // packages/dsh-plugin-agent-mesh/ui/src/components/settings.ts
  function WorkspaceRowLeading(props) {
    const [external, adapterId] = useMeshStore(
      (s) => props.sessionId ? [s.isExternal(props.sessionId), s.targetFor(props.sessionId)] : [false, "dsh"]
    );
    if (!props.sessionId || !external || adapterId === "dsh") return null;
    return h(
      "span",
      { className: "am-row-logo", title: displayAdapterName(adapterId) },
      h(AgentLogo, { adapterId, size: 24 })
    );
  }
  __name(WorkspaceRowLeading, "WorkspaceRowLeading");
  function summarizeAdapterDefaults(adapter, settings3) {
    const cfg = settings3?.adapters?.[adapter.id] || {};
    const caps = extractCaps(adapter, null);
    const parts = [];
    if (cfg.defaultModelId) {
      const hit = caps.models?.options?.find((m) => m.id === cfg.defaultModelId);
      parts.push(hit?.label || cfg.defaultModelId);
    } else {
      parts.push(tr("chat.defaultModel"));
    }
    if (cfg.defaultReasoningEffort) {
      parts.push(localizeOption(EFFORT_LABELS, cfg.defaultReasoningEffort, cfg.defaultReasoningEffort));
    }
    if (cfg.permissionPolicy) {
      const perm = PERMISSION_POLICY_OPTIONS.find((p) => p.id === cfg.permissionPolicy);
      parts.push(perm?.label || cfg.permissionPolicy);
    }
    if (cfg.workspaceMode === "worktree") parts.push(tr("chat.wsIsolatedTitle"));
    else if (cfg.workspaceMode === "inherit") parts.push(tr("chat.wsInheritTitle"));
    return parts.join(" · ");
  }
  __name(summarizeAdapterDefaults, "summarizeAdapterDefaults");
  function AgentProfileCard(props) {
    const s = useMeshStore();
    const adapter = props.adapter;
    const [localOverride, setLocalOverride] = React.useState({});
    const [commandDraft, setCommandDraft] = React.useState(null);
    const [advancedOpen, setAdvancedOpen] = React.useState(false);
    const [saveMsg, setSaveMsg] = React.useState("");
    const caps = extractCaps(adapter, null);
    const isProbing = s.probingIds.has(adapter.id);
    const stored = s.settings?.adapters?.[adapter.id] || {};
    const current = { ...stored, ...localOverride };
    const persistPatch = /* @__PURE__ */ __name(async (patchObj) => {
      setLocalOverride((prev) => ({ ...prev, ...patchObj }));
      setSaveMsg(tr("swarm.saving"));
      try {
        const data = await saveSettings({
          adapters: {
            ...s.settings?.adapters || {},
            [adapter.id]: {
              ...s.settings?.adapters?.[adapter.id] || {},
              ...localOverride,
              ...patchObj
            }
          }
        });
        setLocalOverride({});
        setSaveMsg(tr("settings.autoSaved"));
        if (data?.settings || data?.adapters) {
          s.applySnapshot({
            ...data.settings ? { settings: data.settings } : {},
            ...data.adapters ? { adapters: data.adapters } : {}
          });
        } else {
          await s.refreshState();
        }
        setTimeout(() => setSaveMsg(""), 1800);
      } catch (error) {
        setSaveMsg(describeError(error, tr("settings.saveFailed")));
      }
    }, "persistPatch");
    const isEnabled = current.enabled !== void 0 ? Boolean(current.enabled) : adapter.enabled !== false;
    const probed = Boolean(adapter.capabilities);
    const status = !adapter.found ? "missing" : !isEnabled ? "disabled" : "ready";
    const effectiveCommand = commandDraft !== null ? commandDraft : current.command || "";
    const capBadges = [];
    if (caps.models) capBadges.push(tr("settings.modelCount", { count: caps.models.options.length }));
    if (caps.efforts) capBadges.push(tr("settings.supportsEffort"));
    if (caps.modes) capBadges.push(tr("settings.modeCount", { count: caps.modes.options.length }));
    return h(
      "div",
      { className: "am-profile" },
      h(
        "div",
        { className: "am-profile-head" },
        h(
          "div",
          { className: "am-profile-id" },
          h(
            "span",
            { className: "am-agent-avatar" },
            h(AgentFace, { adapterId: adapter.id, size: 28 })
          ),
          h(
            "div",
            null,
            h("h3", { className: "am-profile-name" }, displayAdapterName(adapter.id, adapter.title)),
            h(
              "div",
              { className: "am-profile-meta" },
              h(StatusPill, {
                status,
                ...status === "missing" && adapter.tier === "official-acp-adapter" ? { label: tr("settings.noAcpAdapter") } : {}
              }),
              ...capBadges.map((tag) => h("span", { key: tag, className: "am-tag" }, tag)),
              saveMsg ? h("span", { className: "am-save-badge" }, saveMsg) : null
            )
          )
        ),
        h(
          "div",
          { className: "am-row-actions" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              disabled: !adapter.found || !isEnabled || isProbing,
              onClick: /* @__PURE__ */ __name(() => void s.probeAdapter(adapter.id), "onClick")
            },
            isProbing ? tr("swarm.probing") : tr("settings.reprobe")
          ),
          props.onClose ? h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: props.onClose },
            tr("common.collapse")
          ) : null
        )
      ),
      h(AdapterQuotaDetails, { adapter }),
      adapter.found ? null : h(
        "div",
        { className: "am-agent-toolbar", "data-role": "missing-agent-next-step" },
        h(
          "span",
          { className: "am-notice" },
          tr("settings.cliMissingNotice", { notes: adapter.notes || tr("settings.cliNotFoundOnPathDot") })
        ),
        h(RediscoverButton, {})
      ),
      h(
        "div",
        { className: "am-profile-section" },
        h(
          "div",
          { className: "am-defaults" },
          h(
            "label",
            { className: "am-field" },
            tr("chat.defaultModel"),
            caps.models ? h(
              "select",
              {
                className: "am-select",
                value: current.defaultModelId || "",
                onChange: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModelId: e.target.value }), "onChange")
              },
              h("option", { value: "" }, tr("settings.followCliDefault")),
              ...renderSelectOptions(caps.models.options)
            ) : h("input", {
              className: "am-input",
              value: current.defaultModelId || "",
              disabled: probed && !current.defaultModelId,
              placeholder: probed ? tr("settings.cliNoModelList") : tr("settings.pickAfterProbe"),
              onChange: /* @__PURE__ */ __name((e) => setLocalOverride((prev) => ({ ...prev, defaultModelId: e.target.value })), "onChange"),
              onBlur: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModelId: e.target.value }), "onBlur")
            })
          ),
          h(
            "label",
            {
              className: "am-field",
              title: tr("settings.runModeTitle")
            },
            tr("chat.runMode"),
            caps.modes ? h(
              "select",
              {
                className: "am-select",
                value: current.defaultModeId || "",
                onChange: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModeId: e.target.value }), "onChange")
              },
              h("option", { value: "" }, tr("settings.followCliDefault")),
              ...caps.modes.options.map(
                (m) => h(
                  "option",
                  { key: m.id, value: m.id, title: m.description || void 0 },
                  localizeOption(MODE_LABELS, m.id, m.label)
                )
              )
            ) : h("input", {
              className: "am-input",
              value: current.defaultModeId || "",
              disabled: probed && !current.defaultModeId,
              placeholder: probed ? tr("settings.cliNoModeSwitch") : tr("settings.pickAfterProbe"),
              onChange: /* @__PURE__ */ __name((e) => setLocalOverride((prev) => ({ ...prev, defaultModeId: e.target.value })), "onChange"),
              onBlur: /* @__PURE__ */ __name((e) => void persistPatch({ defaultModeId: e.target.value }), "onBlur")
            })
          )
        ),
        caps.efforts && caps.efforts.options.length > 0 ? h(
          "div",
          { className: "am-field" },
          tr("settings.defaultEffort"),
          h(
            "div",
            { className: "am-effort-pills" },
            h(
              "button",
              {
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(!current.defaultReasoningEffort),
                onClick: /* @__PURE__ */ __name(() => void persistPatch({ defaultReasoningEffort: "" }), "onClick")
              },
              tr("swarm.followDefault")
            ),
            ...caps.efforts.options.map(
              (o) => h(
                "button",
                {
                  key: o.id,
                  type: "button",
                  className: "am-chip-toggle",
                  "data-on": String(current.defaultReasoningEffort === o.id),
                  onClick: /* @__PURE__ */ __name(() => void persistPatch({ defaultReasoningEffort: o.id }), "onClick")
                },
                localizeOption(EFFORT_LABELS, o.id, o.label)
              )
            )
          )
        ) : null,
        h(
          "div",
          { className: "am-field" },
          tr("settings.permissionPolicy"),
          h(
            "div",
            { className: "am-effort-pills" },
            h(
              "button",
              {
                type: "button",
                className: "am-chip-toggle",
                "data-on": String(!current.permissionPolicy),
                onClick: /* @__PURE__ */ __name(() => void persistPatch({ permissionPolicy: "" }), "onClick")
              },
              tr("swarm.followGlobal")
            ),
            ...PERMISSION_POLICY_OPTIONS.map(
              (p) => h(
                "button",
                {
                  key: p.id,
                  type: "button",
                  className: "am-chip-toggle",
                  "data-on": String(current.permissionPolicy === p.id),
                  onClick: /* @__PURE__ */ __name(() => void persistPatch({ permissionPolicy: p.id }), "onClick")
                },
                p.label
              )
            )
          )
        ),
        h(
          "div",
          { className: "am-field" },
          tr("settings.workspaceMode"),
          h(
            "div",
            { className: "am-effort-pills" },
            ...[
              { id: "", label: tr("swarm.followGlobal") },
              { id: "worktree", label: tr("chat.wsIsolatedTitle") },
              { id: "inherit", label: tr("chat.wsInheritTitle") }
            ].map(
              (opt) => h(
                "button",
                {
                  key: opt.id || "default",
                  type: "button",
                  className: "am-chip-toggle",
                  "data-on": String((current.workspaceMode || "") === opt.id),
                  onClick: /* @__PURE__ */ __name(() => void persistPatch({ workspaceMode: opt.id }), "onClick")
                },
                opt.label
              )
            )
          )
        )
      ),
      h(
        "div",
        { className: "am-adv-box" },
        h(
          "button",
          {
            type: "button",
            className: "am-adv-toggle",
            "aria-expanded": String(advancedOpen),
            onClick: /* @__PURE__ */ __name(() => setAdvancedOpen((v) => !v), "onClick")
          },
          advancedOpen ? tr("settings.advancedOpen") : tr("settings.advancedClosed")
        ),
        advancedOpen ? h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: "10px" } },
          h(
            "div",
            { className: "am-field" },
            tr("settings.discoveredCommand"),
            h(
              "div",
              { className: "am-mono" },
              adapter.found ? `${adapter.command} ${(adapter.args || []).join(" ")}`.trim() : adapter.notes || tr("settings.cliNotFoundOnPath")
            )
          ),
          h(
            "div",
            { className: "am-field" },
            tr("settings.executableOverride"),
            h(
              "div",
              { className: "am-adv-row" },
              h("input", {
                className: "am-input",
                value: effectiveCommand,
                placeholder: tr("settings.autoDiscoverPlaceholder"),
                onChange: /* @__PURE__ */ __name((e) => setCommandDraft(e.target.value), "onChange"),
                onKeyDown: /* @__PURE__ */ __name((e) => {
                  if (e.key === "Enter" && !e.nativeEvent?.isComposing) {
                    e.preventDefault();
                    void persistPatch({ command: effectiveCommand.trim() });
                    setCommandDraft(null);
                  }
                }, "onKeyDown")
              }),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny primary",
                  disabled: commandDraft === null || commandDraft === (current.command || ""),
                  onClick: /* @__PURE__ */ __name(() => {
                    void persistPatch({ command: effectiveCommand.trim() });
                    setCommandDraft(null);
                  }, "onClick")
                },
                tr("settings.applyPath")
              )
            )
          )
        ) : null
      )
    );
  }
  __name(AgentProfileCard, "AgentProfileCard");
  function AgentRoster() {
    const s = useMeshStore();
    const adapters = s.adapters;
    const [expandedId, setExpandedId] = React.useState(
      () => adapters[0]?.id || null
    );
    const [showMissing, setShowMissing] = React.useState(false);
    const selected = expandedId === "" ? null : adapters.find((a) => a.id === expandedId) || (expandedId === null ? adapters[0] : null);
    if (adapters.length === 0) {
      return h(AgentDiscoveryGuide, { adapters });
    }
    const installedAdapters = adapters.filter((a) => a.found);
    const missingAdapters = adapters.filter((a) => !a.found);
    const visiblePrimary = installedAdapters.length > 0 ? installedAdapters : adapters;
    const toggleAdapterEnabled = /* @__PURE__ */ __name(async (adapter, nextEnabled) => {
      const source = tr("settings.toggleEnabledAria", { agent: displayAdapterName(adapter.id, adapter.title) });
      try {
        const data = await saveSettings({
          adapters: {
            ...s.settings?.adapters || {},
            [adapter.id]: {
              ...s.settings?.adapters?.[adapter.id] || {},
              enabled: nextEnabled
            }
          }
        });
        if (data?.settings || data?.adapters) {
          s.applySnapshot({
            ...data.settings ? { settings: data.settings } : {},
            ...data.adapters ? { adapters: data.adapters } : {}
          });
        } else {
          await s.refreshState();
        }
        s.clearErrors(source);
      } catch (error) {
        s.reportError(source, error, { retry: /* @__PURE__ */ __name(() => toggleAdapterEnabled(adapter, nextEnabled), "retry") });
      }
    }, "toggleAdapterEnabled");
    const renderCard = /* @__PURE__ */ __name((a) => {
      const cfg = s.settings?.adapters?.[a.id] || {};
      const isEnabled = cfg.enabled !== void 0 ? Boolean(cfg.enabled) : a.enabled !== false;
      const status = !a.found ? "missing" : !isEnabled ? "disabled" : "ready";
      const isSelected = selected?.id === a.id;
      const caps = extractCaps(a, null);
      const capTags = [];
      if (caps.models) capTags.push(tr("settings.modelCount", { count: caps.models.options.length }));
      if (caps.efforts) capTags.push(tr("chat.effortConfigFallback"));
      if (caps.modes) capTags.push(tr("settings.modeCountShort", { count: caps.modes.options.length }));
      return h(
        "div",
        {
          key: a.id,
          className: "am-agent-card",
          "data-selected": String(isSelected),
          "data-disabled": String(!a.found || !isEnabled),
          onClick: /* @__PURE__ */ __name(() => setExpandedId((prev) => prev === a.id ? "" : a.id), "onClick")
        },
        h(
          "div",
          { className: "am-agent-card-top" },
          h(
            "div",
            { className: "am-agent-card-id" },
            h(
              "span",
              { className: "am-agent-avatar" },
              h(AgentFace, { adapterId: a.id, size: 28 })
            ),
            h(
              "div",
              { className: "am-row-text" },
              h("div", { className: "am-agent-card-title" }, displayAdapterName(a.id, a.title)),
              h(
                "div",
                { className: "am-agent-card-sub" },
                h(StatusPill, {
                  status,
                  ...status === "missing" && a.tier === "official-acp-adapter" ? { label: tr("settings.noAcpAdapter") } : {}
                })
              )
            )
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-switch-toggle",
              "data-on": String(isEnabled),
              title: isEnabled ? tr("settings.enabledClickToDisable") : tr("settings.disabledClickToEnable"),
              onClick: /* @__PURE__ */ __name((e) => {
                e.stopPropagation();
                void toggleAdapterEnabled(a, !isEnabled);
              }, "onClick")
            },
            h("span", { className: "am-switch-knob" })
          )
        ),
        h(
          "div",
          { className: "am-agent-summary", title: summarizeAdapterDefaults(a, s.settings) },
          a.found ? summarizeAdapterDefaults(a, s.settings) : a.notes || tr("settings.cliNotDetectedYet")
        ),
        capTags.length > 0 ? h(
          "div",
          { className: "am-agent-caps" },
          ...capTags.map((tag) => h("span", { key: tag, className: "am-tag" }, tag))
        ) : null,
        h(AdapterQuotaSummary, { adapter: a }),
        h(
          "div",
          { className: "am-agent-card-foot" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-on": String(isSelected),
              onClick: /* @__PURE__ */ __name((e) => {
                e.stopPropagation();
                setExpandedId((prev) => prev === a.id ? "" : a.id);
              }, "onClick")
            },
            isSelected ? tr("settings.collapseConfig") : tr("chat.configure")
          ),
          a.found && isEnabled && a.quotaSupport !== "unsupported" ? h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              disabled: isQuotaRefreshing(a.id) || isAnyQuotaRefreshing(),
              onClick: /* @__PURE__ */ __name((e) => {
                e.stopPropagation();
                void refreshAdapterQuota(a.id);
              }, "onClick")
            },
            isQuotaRefreshing(a.id) ? tr("quota.refreshing") : tr("quota.refreshQuota")
          ) : null
        )
      );
    }, "renderCard");
    const canRefreshAny = adapters.some((adapter) => {
      const cfg = s.settings?.adapters?.[adapter.id];
      const isEnabled = cfg?.enabled !== void 0 ? Boolean(cfg.enabled) : adapter.enabled !== false;
      return adapter.found && isEnabled && adapter.quotaSupport !== "unsupported";
    });
    const refreshingAll = isAnyQuotaRefreshing();
    return h(
      "div",
      { className: "am-roster" },
      h(
        "div",
        { className: "am-agent-toolbar" },
        h(
          "span",
          { className: "am-notice" },
          tr("settings.rosterSummary", { count: installedAdapters.length })
        ),
        canRefreshAny ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: refreshingAll,
            onClick: /* @__PURE__ */ __name(() => void refreshAllAdapterQuotas(), "onClick")
          },
          refreshingAll ? tr("settings.refreshingQuotas") : tr("settings.refreshAllQuotas")
        ) : null
      ),
      installedAdapters.length === 0 ? h(AgentDiscoveryGuide, { adapters }) : null,
      h("div", { className: "am-agent-grid" }, ...visiblePrimary.map(renderCard)),
      selected ? h(AgentProfileCard, {
        key: selected.id,
        adapter: selected,
        onClose: /* @__PURE__ */ __name(() => setExpandedId(""), "onClose")
      }) : null,
      installedAdapters.length > 0 && missingAdapters.length > 0 ? h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "10px" } },
        h(
          "button",
          {
            type: "button",
            className: "am-agent-more-btn",
            "aria-expanded": String(showMissing),
            onClick: /* @__PURE__ */ __name(() => setShowMissing((v) => !v), "onClick")
          },
          showMissing ? tr("settings.collapseMissing", { count: missingAdapters.length }) : tr("settings.showMissing", { count: missingAdapters.length })
        ),
        showMissing ? h(MissingAgentsHint) : null,
        showMissing ? h("div", { className: "am-agent-grid" }, ...missingAdapters.map(renderCard)) : null
      ) : null
    );
  }
  __name(AgentRoster, "AgentRoster");
  function ActiveSessionsSection() {
    const s = useMeshStore();
    const [diffText, setDiffText] = React.useState("");
    const activeSessions = s.sessions.filter((v) => v.session?.status !== "closed");
    const listSnap = getSessionsService()?.list?.getSnapshot?.();
    const archivedIds = getArchivedDshSessionIds();
    if (activeSessions.length === 0) {
      if (s.startup?.active || s.startup?.waiting?.length) return null;
      return h("div", { className: "am-empty-card" }, tr("settings.noRunningSessions"));
    }
    return h(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "14px" } },
      h(
        "div",
        { className: "am-list" },
        ...activeSessions.map((v) => {
          const linkedDshId = s.findDshSessionByAcpSession(v.session.id);
          const canOpen = Boolean(
            linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds)
          );
          return h(
            "div",
            { key: v.session.id, className: "am-row" },
            h(
              "div",
              { className: "am-row-main" },
              h(AgentLogo, { adapterId: v.session.adapterId, size: 20 }),
              h(
                "div",
                { className: "am-row-text" },
                h(
                  "div",
                  { className: "am-row-title" },
                  displayAdapterName(v.session.adapterId),
                  sessionPill(v)
                ),
                h(
                  "div",
                  { className: "am-row-hint" },
                  v.worktree ? tr("swarm.worktreeChip", { branch: v.worktree.branch }) : v.session.cwd
                )
              )
            ),
            h(
              "div",
              { className: "am-row-actions" },
              canOpen ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  onClick: /* @__PURE__ */ __name(() => openDshSession(linkedDshId, {
                    adapterId: v.session.adapterId,
                    acpSessionId: v.session.id
                  }), "onClick")
                },
                tr("swarm.open")
              ) : null,
              h(WorktreeActions, {
                sessionId: v.session.id,
                worktree: Boolean(v.worktree),
                onDiff: setDiffText,
                onMerge: /* @__PURE__ */ __name((result, dryRun) => {
                  setDiffText(describeMerge(result, dryRun));
                  void s.refreshState();
                }, "onMerge"),
                onClosed: /* @__PURE__ */ __name(() => {
                  s.clearBoundSession(v.session.id);
                  s.patchSession(v.session.id, { status: "closed" });
                  if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === v.session.id) {
                    void clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
                  }
                  void s.refreshState();
                }, "onClosed")
              })
            )
          );
        })
      ),
      diffText ? h("pre", { className: "am-diff-box" }, diffText) : null
    );
  }
  __name(ActiveSessionsSection, "ActiveSessionsSection");
  var SKILL_STATE_GLYPHS = {
    linked: "✓",
    native: "○",
    redundant: "⇄",
    conflict: "✗",
    dangling: "－",
    missing: "＋"
  };
  function skillStateGlyph(state) {
    if (!state) return "·";
    return SKILL_STATE_GLYPHS[state] ?? "·";
  }
  __name(skillStateGlyph, "skillStateGlyph");
  var SKILL_ENTRY_RANK = {
    conflict: 0,
    missing: 1,
    dangling: 2,
    redundant: 3,
    linked: 4,
    native: 5
  };
  function targetHealthTone(t) {
    if (t.counts.conflict > 0) return "err";
    if (t.counts.missing > 0 || Number(t.counts.dangling ?? 0) > 0 || Number(t.counts.redundant ?? 0) > 0) {
      return "warn";
    }
    return "ok";
  }
  __name(targetHealthTone, "targetHealthTone");
  function targetShortSummary(t) {
    const parts = [];
    if (t.target.native) {
      parts.push(tr("settings.syncNative", { count: Number(t.counts.native ?? 0) }));
      if (Number(t.counts.redundant ?? 0) > 0) parts.push(tr("settings.syncRedundant", { count: Number(t.counts.redundant ?? 0) }));
      if (t.counts.conflict > 0) parts.push(tr("settings.syncConflict", { count: t.counts.conflict }));
    } else {
      parts.push(tr("settings.syncLinked", { count: t.counts.linked }));
      if (t.counts.missing > 0) parts.push(tr("settings.syncMissing", { count: t.counts.missing }));
      if (t.counts.conflict > 0) parts.push(tr("settings.syncConflict", { count: t.counts.conflict }));
      if (Number(t.counts.dangling ?? 0) > 0) parts.push(tr("settings.syncDangling", { count: Number(t.counts.dangling ?? 0) }));
    }
    return `${t.target.label} · ${parts.join(" / ")}`;
  }
  __name(targetShortSummary, "targetShortSummary");
  function isAbnormalSkillState(state) {
    return state === "conflict" || state === "missing" || state === "dangling";
  }
  __name(isAbnormalSkillState, "isAbnormalSkillState");
  function SkillSyncSection() {
    const s = useMeshStore();
    const [scope, setScope] = React.useState("global");
    const [projectDir, setProjectDir] = React.useState("");
    const [prune, setPrune] = React.useState(false);
    const [statusMsg, setStatusMsg] = React.useState("");
    const [detailsOpen, setDetailsOpen] = React.useState(false);
    const scan = /* @__PURE__ */ __name(() => void s.refreshSkills(scope, projectDir.trim()), "scan");
    React.useEffect(() => {
      if (!s.skillsReport) void s.refreshSkills("global");
    }, []);
    const runSync = /* @__PURE__ */ __name(async (dryRun) => {
      setStatusMsg(dryRun ? tr("settings.previewing") : tr("settings.syncing"));
      try {
        const data = await runSkillSync({
          scope,
          projectDir: projectDir.trim() || void 0,
          dryRun,
          prune
        });
        s.skillsReport = data.inspectionAfter;
        const count2 = (data.actions || []).filter(
          (a) => a.action === "linked" || a.action === "would_link"
        ).length;
        setStatusMsg(dryRun ? tr("settings.previewDone", { count: count2 }) : tr("settings.syncDone", { count: count2 }));
        s.notify();
      } catch (error) {
        setStatusMsg(describeError(error, tr("settings.syncFailed")));
      }
    }, "runSync");
    const report = s.skillsReport;
    const abnormalAlerts = [];
    for (const t of report?.targets || []) {
      for (const entry of t.entries || []) {
        if (isAbnormalSkillState(entry.state)) {
          abnormalAlerts.push({
            targetLabel: t.target.label,
            name: entry.name || tr("settings.unknown"),
            state: entry.state || "",
            reason: entry.reason || ""
          });
        }
      }
    }
    return h(
      "div",
      { className: "am-skill-sync-card", "data-role": "skill-sync-section" },
      h(
        "div",
        { className: "am-head-row" },
        h(
          "div",
          null,
          h("div", { className: "am-row-title" }, tr("settings.skillVisibility")),
          h(
            "div",
            { className: "am-row-hint" },
            report ? tr("settings.skillSourceSummary", { dir: report.sourceDir, count: report.skills.length }) : tr("settings.skillSourceHint")
          )
        ),
        h(
          "div",
          { className: "am-row-actions" },
          h(
            "select",
            {
              className: "am-select",
              value: scope,
              title: tr("settings.syncScope"),
              onChange: /* @__PURE__ */ __name((event) => setScope(event.target.value), "onChange")
            },
            h("option", { value: "global" }, tr("skills.scopeGlobal")),
            h("option", { value: "project" }, tr("skills.scopeProject"))
          ),
          scope === "project" ? h("input", {
            className: "am-input",
            style: { width: "180px" },
            value: projectDir,
            placeholder: tr("settings.projectDirPlaceholder"),
            onChange: /* @__PURE__ */ __name((event) => setProjectDir(event.target.value), "onChange")
          }) : null,
          h(
            "label",
            { className: "am-check" },
            h("input", {
              type: "checkbox",
              checked: prune,
              onChange: /* @__PURE__ */ __name((event) => setPrune(event.target.checked), "onChange")
            }),
            tr("settings.cleanDangling")
          ),
          h("button", { type: "button", className: "am-btn", onClick: scan }, tr("settings.scan")),
          h("button", { type: "button", className: "am-btn", onClick: /* @__PURE__ */ __name(() => void runSync(true), "onClick") }, tr("settings.preview")),
          h(
            "button",
            { type: "button", className: "am-btn primary", onClick: /* @__PURE__ */ __name(() => void runSync(false), "onClick") },
            tr("settings.syncLinks")
          )
        )
      ),
      statusMsg ? h("div", { className: "am-notice" }, statusMsg) : null,
      report && (report.issues || []).length > 0 ? h(
        "div",
        { className: "am-notice", style: { display: "flex", flexDirection: "column", gap: "4px" } },
        h("strong", null, tr("settings.frontmatterDiagnostics")),
        ...(report.issues || []).map(
          (issue, index) => h("div", { key: `${issue.name}-${index}` }, tr("settings.frontmatterIssue", { name: issue.name, detail: issue.detail || issue.code || "" }))
        )
      ) : null,
      report ? h(
        "div",
        { className: "am-skill-sync-strip" },
        ...(report.targets || []).map(
          (t) => h(
            "span",
            {
              key: t.target.id,
              className: "am-skill-sync-pill",
              "data-tone": targetHealthTone(t),
              title: t.target.targetDir
            },
            targetShortSummary(t)
          )
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            style: { marginLeft: "auto" },
            "data-role": "skill-sync-details-toggle",
            "aria-expanded": String(detailsOpen),
            onClick: /* @__PURE__ */ __name(() => setDetailsOpen((v) => !v), "onClick")
          },
          detailsOpen ? tr("settings.collapseDetails") : abnormalAlerts.length > 0 ? tr("settings.expandDetailsCount", { count: abnormalAlerts.length }) : tr("settings.expandDetails")
        )
      ) : null,
      report && !detailsOpen && abnormalAlerts.length > 0 ? h(
        "div",
        { className: "am-skill-sync-alerts", "data-role": "skill-sync-alerts" },
        ...abnormalAlerts.map(
          (alert, index) => h(
            "div",
            { key: `${alert.targetLabel}-${alert.name}-${index}` },
            `${skillStateGlyph(alert.state)} ${alert.targetLabel} / ${alert.name}${alert.reason ? tr("settings.alertReason", { reason: alert.reason }) : ""}`
          )
        )
      ) : null,
      report && detailsOpen ? h(
        "div",
        { className: "am-list", "data-role": "skill-sync-details" },
        ...(report.targets || []).map((t) => {
          const sortedEntries = (t.entries || []).slice().sort((a, b) => {
            const rankDiff = (SKILL_ENTRY_RANK[a.state || ""] ?? 9) - (SKILL_ENTRY_RANK[b.state || ""] ?? 9);
            if (rankDiff !== 0) return rankDiff;
            return String(a.name || "").localeCompare(String(b.name || ""));
          });
          return h(
            "div",
            { key: t.target.id, className: "am-row" },
            h(
              "div",
              { className: "am-row-text" },
              h("div", { className: "am-row-title" }, t.target.label),
              h("div", { className: "am-row-hint" }, t.target.targetDir),
              sortedEntries.length > 0 ? h(
                "div",
                {
                  className: "am-row-hint",
                  style: { display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "4px", whiteSpace: "normal" }
                },
                ...sortedEntries.map(
                  (entry) => h(
                    "span",
                    {
                      key: `${t.target.id}-${entry.name}`,
                      className: "am-skill-sync-entry",
                      "data-state": entry.state || "",
                      title: entry.reason || entry.state || ""
                    },
                    `${skillStateGlyph(entry.state)} ${entry.name}`
                  )
                )
              ) : null
            ),
            h(
              "span",
              { className: "am-notice", style: { whiteSpace: "nowrap", flex: "none" } },
              t.target.native ? tr("settings.nativeSummary", { native: Number(t.counts.native ?? 0), redundant: Number(t.counts.redundant ?? 0), conflict: t.counts.conflict }) : tr("settings.linkSummary", { linked: t.counts.linked, missing: t.counts.missing, conflict: t.counts.conflict })
            )
          );
        })
      ) : null
    );
  }
  __name(SkillSyncSection, "SkillSyncSection");
  function GlobalDefaultsSection() {
    const s = useMeshStore();
    const [draft, setDraft] = React.useState(null);
    const [saveMsg, setSaveMsg] = React.useState("");
    React.useEffect(() => {
      if (s.settings && !draft) setDraft(structuredClone(s.settings));
    }, [s.settings]);
    const settings3 = draft || s.settings;
    if (!settings3) return null;
    const save = /* @__PURE__ */ __name(async () => {
      setSaveMsg(tr("swarm.saving"));
      try {
        const data = await saveSettings(settings3);
        setDraft(structuredClone(data.settings));
        setSaveMsg(tr("settings.saved"));
        if (data?.settings || data?.adapters) {
          s.applySnapshot({
            ...data.settings ? { settings: data.settings } : {},
            ...data.adapters ? { adapters: data.adapters } : {}
          });
        } else {
          await s.refreshState();
        }
        setTimeout(() => setSaveMsg(""), 2e3);
      } catch (error) {
        setSaveMsg(describeError(error, tr("settings.saveFailed")));
      }
    }, "save");
    return h(
      "div",
      null,
      h("p", { className: "am-group-title" }, tr("settings.tabDefaults")),
      h(
        "div",
        { className: "am-list" },
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, tr("settings.approvalPolicy")),
            h("div", { className: "am-row-hint" }, tr("settings.approvalPolicyDesc"))
          ),
          h(
            "select",
            {
              className: "am-select",
              value: settings3.defaultPermissionPolicy,
              onChange: /* @__PURE__ */ __name((e) => setDraft({
                ...settings3,
                defaultPermissionPolicy: e.target.value
              }), "onChange")
            },
            ...PERMISSION_POLICY_OPTIONS.map(
              (p) => h("option", { key: p.id, value: p.id }, p.label)
            )
          )
        ),
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, tr("settings.defaultWorkspaceMode")),
            h("div", { className: "am-row-hint" }, tr("settings.defaultWorkspaceModeDesc"))
          ),
          h(
            "select",
            {
              className: "am-select",
              value: settings3.defaultWorkspaceMode,
              onChange: /* @__PURE__ */ __name((e) => setDraft({ ...settings3, defaultWorkspaceMode: e.target.value }), "onChange")
            },
            h("option", { value: "worktree" }, tr("chat.wsIsolatedTitle")),
            h("option", { value: "inherit" }, tr("chat.wsInheritTitle"))
          )
        ),
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, tr("settings.chatPrewarm")),
            h(
              "div",
              { className: "am-row-hint", style: { whiteSpace: "normal" } },
              tr("settings.chatPrewarmDesc")
            )
          ),
          h(
            "select",
            {
              className: "am-select",
              "aria-label": tr("settings.chatPrewarm"),
              value: settings3.interactiveWarmMode ?? "balanced",
              onChange: /* @__PURE__ */ __name((e) => {
                const mode = e.target.value;
                if (mode === "economy" || mode === "balanced" || mode === "responsive") {
                  setDraft({ ...settings3, interactiveWarmMode: mode });
                }
              }, "onChange")
            },
            h("option", { value: "economy" }, tr("settings.prewarmEconomyOption")),
            h("option", { value: "balanced" }, tr("settings.prewarmBalancedOption")),
            h("option", { value: "responsive" }, tr("settings.prewarmResponsiveOption"))
          )
        ),
        h(
          "div",
          { className: "am-row" },
          h(
            "div",
            { className: "am-row-text" },
            h("div", { className: "am-row-title" }, tr("skills.defaultWorkDir")),
            h("div", { className: "am-row-hint" }, tr("settings.defaultWorkDirDesc"))
          ),
          h("input", {
            className: "am-input",
            placeholder: tr("settings.followProjectPlaceholder"),
            value: settings3.defaultCwd,
            onChange: /* @__PURE__ */ __name((e) => setDraft({ ...settings3, defaultCwd: e.target.value }), "onChange")
          })
        )
      ),
      h(
        "div",
        { className: "am-footer-bar", style: { marginTop: "10px" } },
        saveMsg ? h("span", { className: "am-notice" }, saveMsg) : null,
        h("button", { type: "button", className: "am-btn primary", onClick: /* @__PURE__ */ __name(() => void save(), "onClick") }, tr("settings.saveSettings"))
      )
    );
  }
  __name(GlobalDefaultsSection, "GlobalDefaultsSection");

  // packages/dsh-plugin-agent-mesh/ui/src/components/startup-activity.ts
  var stageNames = {
    get queued() {
      return tr("settings.phaseQueued");
    },
    get starting() {
      return tr("settings.phaseStarting");
    },
    get connect() {
      return tr("settings.phaseConnect");
    },
    get initialize() {
      return tr("settings.phaseInitialize");
    },
    get "session/new"() {
      return tr("settings.phaseSessionNew");
    },
    get "session/load"() {
      return tr("settings.phaseSessionLoad");
    }
  };
  var sources = {
    get interactive() {
      return tr("settings.purposeInteractive");
    },
    get swarm() {
      return tr("settings.purposeSwarm");
    },
    get warm() {
      return tr("settings.purposeWarm");
    }
  };
  var outcomes = {
    get succeeded() {
      return tr("settings.outcomeSucceeded");
    },
    get failed() {
      return tr("settings.outcomeFailed");
    },
    get cancelled() {
      return tr("settings.outcomeCancelled");
    }
  };
  var elapsed = /* @__PURE__ */ __name((ms) => ms < 1e3 ? `${ms} ms` : tr("settings.seconds", { value: (ms / 1e3).toFixed(1) }), "elapsed");
  function row(job, label, tone, tick, hint) {
    return h(
      "div",
      { key: job.id, className: "am-row" },
      h(
        "div",
        { className: "am-row-text" },
        h(
          "div",
          { className: "am-row-title", style: { flexWrap: "wrap", overflowWrap: "anywhere" } },
          displayAdapterName(job.adapter),
          h("span", { className: "am-tag" }, sources[job.priority]),
          job.memberName ? `@${job.memberName}` : null,
          h(StatusPill, { tone, label }),
          h("span", { style: { fontVariantNumeric: "tabular-nums" } }, elapsed(job.elapsedMs + tick))
        ),
        hint ? h("div", { className: "am-row-hint", style: { whiteSpace: "normal" } }, hint) : null
      )
    );
  }
  __name(row, "row");
  function warmSummary(warm, tick, connected) {
    const mode = { economy: tr("settings.warmEconomy"), balanced: tr("settings.warmBalanced"), responsive: tr("settings.warmResponsive") }[warm.mode];
    const total = warm.hits + warm.misses;
    const rate = total ? tr("settings.hitRate", { percent: Math.round(100 * warm.hits / total), hits: warm.hits, total }) : tr("settings.noSamples");
    return h(
      "details",
      { style: { marginBottom: "8px" } },
      h(
        "summary",
        { style: { cursor: "pointer" } },
        tr("settings.warmSummary", { mode, idle: warm.idle.length, warming: warm.warming, rate }),
        connected ? null : tr("settings.lastStateSuffix")
      ),
      h(
        "p",
        { className: "am-sub" },
        tr("settings.warmLimitHint", { limit: warm.limit })
      ),
      ...warm.idle.map((entry, i) => h(
        "div",
        { key: i, className: "am-row" },
        h(
          "div",
          { className: "am-row-text" },
          h("div", { className: "am-row-title" }, `${displayAdapterName(entry.adapter)} · ${i + 1}`),
          h(
            "div",
            { className: "am-row-hint", style: { whiteSpace: "normal" } },
            tr("settings.warmIdleEntry", { idle: elapsed(entry.idleMs + tick), remaining: elapsed(Math.max(0, entry.retentionMs - entry.idleMs - tick)) })
          )
        )
      ))
    );
  }
  __name(warmSummary, "warmSummary");
  function StartupActivity() {
    const s = useMeshStore();
    const stats = s.startup;
    const [now, setNow] = React.useState(Date.now());
    const live = Boolean(stats?.running?.length || stats?.waiting?.length);
    const ticking = live || Boolean(stats?.interactiveWarm?.idle.length);
    const connected = s.sseState === "open";
    React.useEffect(() => {
      if (!ticking || !connected) return;
      const timer = globalThis.setInterval(() => setNow(Date.now()), 1e3);
      return () => globalThis.clearInterval(timer);
    }, [ticking, connected]);
    if (!stats || !stats.interactiveWarm && !live && !stats.recent?.length) return null;
    const tick = connected ? Math.max(0, now - (s.startupReceivedAt ?? now)) : 0;
    return h(
      "section",
      { "aria-label": tr("settings.startupAria") },
      stats.interactiveWarm ? warmSummary(stats.interactiveWarm, tick, connected) : null,
      live ? h(
        "div",
        { className: "am-list", style: { maxHeight: "40vh", overflowY: "auto" } },
        h(
          "div",
          { className: "am-row-title", role: "status" },
          tr("settings.startupSummary", { active: stats.active, queued: stats.waiting.length + stats.omitted }),
          connected ? null : tr("settings.disconnectedLastState")
        ),
        ...stats.running.map((job) => row(job, stageNames[job.stage], "warn", tick)),
        ...stats.waiting.map((job) => row(job, tr("common.statusQueued"), "warn", tick, job.blockedBy === "adapter_limit" ? tr("settings.adapterSlotsFull", { max: stats.maxPerAdapter }) : tr("settings.globalSlotsFull", { max: stats.maxConcurrent }))),
        stats.omitted ? h("div", { className: "am-sub" }, tr("settings.moreQueued", { count: stats.omitted })) : null
      ) : null,
      stats.recent.length ? h(
        "details",
        null,
        h("summary", { style: { cursor: "pointer" } }, tr("settings.recentStarts", { count: stats.recent.length, agent: displayAdapterName(stats.recent[0].adapter), outcome: outcomes[stats.recent[0].outcome] })),
        h("div", { className: "am-list" }, ...stats.recent.map((job) => row(
          job,
          outcomes[job.outcome],
          job.outcome === "failed" ? "err" : job.outcome === "succeeded" ? "ok" : "muted",
          0,
          Object.entries(job.stageMs).map(([stage, ms]) => `${stageNames[stage]} ${elapsed(ms)}`).join(" · ")
        )))
      ) : null
    );
  }
  __name(StartupActivity, "StartupActivity");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-member-card.ts
  function pausable(props) {
    const member = props.member;
    if (member.role === "coordinator") return false;
    return member.state !== "killed" && member.state !== "proposed" && member.state !== "spawning";
  }
  __name(pausable, "pausable");
  function canSpawnChild(props) {
    const member = props.member;
    return Number(member.depth) < 2 && member.state !== "killed" && member.state !== "proposed";
  }
  __name(canSpawnChild, "canSpawnChild");
  var GATE_LABELS = {
    get review_request() {
      return tr("swarm.gateKindReview");
    },
    get result() {
      return tr("swarm.gateKindResult");
    }
  };
  function SwarmMemberCard(props) {
    const {
      s,
      swarmId,
      member,
      detail,
      compact,
      selected,
      pending,
      coldResumeEnabled,
      selectedVersion,
      run,
      onInspect,
      onOpenBoard,
      onOpenDiff,
      onPause,
      onResume,
      onSelectVersion,
      onAddChild,
      onDiffMerge
    } = props;
    const signals = memberSignals(member, detail, s);
    const versions = member.sessionHistory ?? [];
    const activeVersion = member.activeVersion ?? 1;
    const viewedVersion = versions.some((entry) => entry.version === selectedVersion) ? selectedVersion : activeVersion;
    const viewed = versions.find((entry) => entry.version === viewedVersion);
    const health = detail.worktreeHealth?.[member.name];
    const gate = props.gate ?? detail.gates?.[member.name] ?? null;
    const paused = member.state === "stopped";
    const showGreenGate = Boolean(gate?.passed && gate.unmerged && member.worktreePath && member.sessionId);
    const recovering = coldResumeEnabled && recoveryNode(detail, member);
    const canControl = !recovering && pausable(props);
    const lines = [];
    if (signals.doing) lines.push(["doing", tr("swarm.signalDoing", { doing: signals.doing })]);
    if (signals.plan) lines.push(["plan", tr("swarm.signalPlan", { plan: signals.plan })]);
    if (signals.blocked) lines.push(["blocked", signals.blocked]);
    if (signals.waitingFor) lines.push(["waiting", tr("swarm.signalWaitingFor", { member: signals.waitingFor })]);
    if (member.lastError) lines.push(["blocked", tr("swarm.signalError", { error: member.lastError })]);
    if (health && health.state !== "ok") {
      lines.push([
        "worktree",
        tr("swarm.worktreeHealthShort", {
          problem: health.state === "missing" ? tr("swarm.worktreeMissing") : tr("swarm.worktreeInvalid"),
          detail: health.message || tr("swarm.worktreeNoDiagnosis")
        })
      ]);
    }
    if (member.state === "proposed") {
      lines.push(["plan", tr("swarm.proposalLine", { brief: member.brief || member.scopeSummary || tr("swarm.pendingReview") })]);
    }
    if (paused) {
      lines.push([
        "paused",
        tr("swarm.pausedLine")
      ]);
    }
    if (gate && !showGreenGate) {
      lines.push([
        "gate",
        gate.passed ? tr("swarm.gatePassedClean") : tr("swarm.gateFailed", { command: gate.failedCommand || tr("swarm.gateVerifyFailed") })
      ]);
    }
    if (viewed && viewed.version !== activeVersion) {
      lines.push([
        "history",
        tr("swarm.readOnlyReplay", { version: viewed.version, commit: shortCommit(viewed.worktreeCommit) })
      ]);
    }
    return h(
      "div",
      {
        key: member.name,
        className: "am-tree-row",
        "data-depth": String(Math.min(2, Number(member.depth) || 0)),
        "data-selected": String(selected),
        "data-proposed": String(member.state === "proposed"),
        "data-paused": String(paused),
        "data-gate": showGreenGate ? "passed" : gate ? "failed" : void 0
      },
      h(
        "div",
        { className: "am-row-main", style: { gap: "8px" } },
        h(AgentFace, { adapterId: member.adapterId, size: 48 }),
        h(
          "div",
          { className: "am-row-text" },
          h(
            "div",
            { className: "am-row-title", style: { flexWrap: "wrap" } },
            `@${member.name}`,
            h("span", { className: "am-tag" }, depthLabel(member.depth)),
            h(StatusPill, { status: member.state }),
            memberPill(s, detail, member),
            showGreenGate ? h(
              "span",
              {
                className: "am-gate-badge",
                "data-role": "gate",
                title: tr("swarm.gateBadgeTitle", {
                  kind: GATE_LABELS[gate?.kind ?? ""] || gate?.kind,
                  ms: gate?.durationMs ?? 0,
                  pending: gate?.changedFiles ? tr("swarm.gatePendingFiles", { count: gate.changedFiles }) : ""
                })
              },
              tr("swarm.gatePassedBadge")
            ) : null
          ),
          h(
            "div",
            { className: "am-row-hint" },
            [
              displayAdapterName(member.adapterId),
              member.model || null,
              member.reasoningEffort ? tr("swarm.effortChip", { effort: localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort) }) : null,
              member.spawnedBy ? tr("swarm.dispatchedBy", { member: member.spawnedBy }) : null,
              member.branch ? tr("swarm.worktreeChip", { branch: member.branch }) : null
            ].filter(Boolean).join(" · ")
          ),
          member.worktreePath ? h(
            "div",
            { className: "am-row-hint", title: member.worktreePath },
            tr("swarm.worktreeStatusTitle", { branch: member.branch || "(detached)", path: member.worktreePath })
          ) : null
        )
      ),
      ...lines.map(
        ([kind, text], idx) => h("div", { key: idx, className: "am-line", "data-kind": kind, title: text }, text)
      ),
      h(
        "div",
        { className: "am-ctrl-group", style: { marginTop: "2px" } },
        versions.length > 0 ? h(
          "select",
          {
            className: "am-select am-version-select",
            style: { maxWidth: "132px", height: "24px" },
            title: tr("swarm.versionSwitchTitleShort"),
            value: String(viewedVersion),
            onChange: /* @__PURE__ */ __name((e) => onSelectVersion(member.name, Number(e.target.value)), "onChange")
          },
          ...versions.map(
            (entry) => h(
              "option",
              { key: entry.version, value: String(entry.version) },
              `v${entry.version}${entry.version === activeVersion ? tr("swarm.versionCurrentSuffix") : tr("swarm.versionReadOnlySuffix")}`
            )
          )
        ) : null,
        canControl ? h(
          "button",
          {
            type: "button",
            className: paused ? "am-btn tiny primary" : "am-btn tiny",
            "data-role": paused ? "resume" : "pause",
            disabled: Boolean(pending),
            title: paused ? tr("swarm.resumeTitle") : tr("swarm.pauseTitle"),
            onClick: /* @__PURE__ */ __name(() => paused ? onResume?.(member.name) : onPause?.(member.name), "onClick")
          },
          paused ? tr("swarm.continue") : tr("swarm.pause")
        ) : null,
        canSpawnChild(props) ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-role": "add-child",
            disabled: Boolean(pending),
            title: tr("swarm.addChildTitle", { member: member.name, depth: Number(member.depth) + 1 }),
            onClick: /* @__PURE__ */ __name(() => onAddChild?.(member.name), "onClick")
          },
          tr("swarm.addChild")
        ) : null,
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            onClick: /* @__PURE__ */ __name(() => onInspect(member.name, "activity"), "onClick")
          },
          tr("swarm.liveActivity")
        ),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            onClick: /* @__PURE__ */ __name(() => onOpenBoard(member.name), "onClick")
          },
          tr("swarm.board")
        ),
        recovering ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-action": "resume-cold-member",
            disabled: Boolean(pending || memberStartup(s, swarmId, member.name) || detail.memberPhases?.[member.name] === "starting"),
            title: health && health.state !== "ok" ? health.message || tr("swarm.worktreeBrokenContinueTitle") : tr("swarm.continueTitle"),
            onClick: /* @__PURE__ */ __name(() => onResume?.(member.name), "onClick")
          },
          tr("swarm.continue")
        ) : null,
        showGreenGate ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            "data-role": "diff-merge",
            disabled: Boolean(pending),
            title: tr("swarm.diffMergeTitle"),
            onClick: /* @__PURE__ */ __name(() => onDiffMerge?.(member), "onClick")
          },
          tr("swarm.diffMerge")
        ) : null,
        member.branch && member.sessionId ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            onClick: /* @__PURE__ */ __name(() => onOpenDiff(member), "onClick")
          },
          "Diff"
        ) : null,
        !compact && member.role !== "coordinator" && member.state !== "killed" && member.state !== "proposed" ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            disabled: Boolean(pending),
            title: tr("swarm.rolloverTitle"),
            onClick: /* @__PURE__ */ __name(() => void run(tr("swarm.rolloverSession"), async () => {
              await s?.swarmAction(
                swarmId,
                `/members/${encodeURIComponent(member.name)}/rollover`,
                {}
              );
              await s?.refreshSwarms();
            }), "onClick")
          },
          tr("swarm.newSession")
        ) : null,
        !compact && member.role !== "coordinator" && member.state !== "killed" && member.state !== "proposed" ? h(
          "button",
          {
            type: "button",
            className: "am-btn tiny danger",
            disabled: Boolean(pending),
            title: tr("swarm.stopMemberTitle"),
            onClick: /* @__PURE__ */ __name(() => void run(tr("swarm.removeMember"), async () => {
              await s?.swarmAction(
                swarmId,
                `/members/${encodeURIComponent(member.name)}/retire`,
                {}
              );
              await s?.refreshSwarms();
            }), "onClick")
          },
          tr("swarm.remove")
        ) : null
      )
    );
  }
  __name(SwarmMemberCard, "SwarmMemberCard");

  // packages/dsh-plugin-agent-mesh/ui/src/components/swarm-members-tab.ts
  function SwarmMembersTab(props) {
    const {
      s,
      swarm: swarm3,
      detail,
      orderedMembers,
      inspectedMember,
      coldResumeEnabled,
      pending,
      selectVersion,
      run,
      inspectMember,
      openMemberBoard,
      openMemberDiff,
      addOpen,
      setAddOpen,
      setNewAdapterId,
      newName,
      setNewName,
      newModel,
      setNewModel,
      newEffort,
      setNewEffort,
      newPerm,
      setNewPerm,
      newWs,
      setNewWs,
      newBrief,
      setNewBrief,
      readyAdapters,
      effectiveAddAdapterId,
      addCaps,
      spawnNewMember,
      diffState,
      setDiffState,
      proposals,
      onPause,
      onResume,
      onAddChild,
      onDiffMerge,
      newParent,
      setNewParent
    } = props;
    const parentCandidates = orderedMembers.filter(
      (member) => Number(member.depth) < 2 && member.state !== "proposed" && member.state !== "killed"
    );
    const effectiveParent = newParent || "coordinator";
    const proposedMembers = proposals.proposedMembers;
    const parkedMembers = proposals.parkedMembers;
    const proposalNames = new Set(
      [...proposedMembers, ...parkedMembers].map((member) => member.name)
    );
    return h(
      "div",
      { className: "am-dock-body" },
      h(
        "div",
        { className: "am-head-row" },
        h("span", { className: "am-notice" }, tr("swarm.memberTotal", { count: orderedMembers.length })),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny primary",
            onClick: /* @__PURE__ */ __name(() => setAddOpen((v) => !v), "onClick")
          },
          addOpen ? tr("swarm.collapseForm") : tr("swarm.dispatchNewMember")
        )
      ),
      proposedMembers.length + parkedMembers.length > 0 ? h(
        "div",
        { className: "am-proposal-panel", "data-role": "proposals" },
        h(
          "div",
          { className: "am-proposal-head" },
          h(
            "span",
            { className: "am-topo-label" },
            tr("swarm.proposedParkedSummary", { proposed: proposedMembers.length, parked: parkedMembers.length })
          ),
          h(
            "div",
            { className: "am-ctrl-group" },
            proposedMembers.length > 0 ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny primary",
                disabled: Boolean(pending),
                onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "start"), "onClick")
              },
              tr("swarm.approveAndStart")
            ) : null,
            proposedMembers.length > 0 ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny",
                disabled: Boolean(pending),
                onClick: /* @__PURE__ */ __name(() => proposals.approve(void 0, "waiting"), "onClick")
              },
              tr("swarm.createParkedOnly")
            ) : null,
            proposedMembers.length > 0 ? h(
              "button",
              {
                type: "button",
                className: "am-btn tiny danger",
                disabled: Boolean(pending),
                onClick: /* @__PURE__ */ __name(() => proposals.discard(void 0), "onClick")
              },
              tr("swarm.rejectWithFeedback")
            ) : null
          )
        ),
        ...proposedMembers.map(
          (member) => h(SwarmProposalCard, {
            key: member.name,
            member,
            adapters: proposals.proposalAdapters,
            pending: proposals.pending,
            onSave: proposals.updateProposal,
            onDelete: proposals.deleteProposal,
            onApprove: /* @__PURE__ */ __name((name, mode) => proposals.approve([name], mode), "onApprove")
          })
        ),
        ...parkedMembers.map(
          (member) => h(
            "div",
            { key: member.name, className: "am-proposal-card", "data-parked": "true" },
            h(
              "div",
              { className: "am-row-title" },
              `@${member.name}`,
              h(StatusPill, { status: "waiting" }),
              h("span", { className: "am-dim" }, tr("swarm.approvedParked"))
            ),
            h("div", { className: "am-proposal-brief" }, member.brief || ""),
            h(
              "div",
              { className: "am-ctrl-group" },
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny primary",
                  disabled: Boolean(pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.startParked(member.name), "onClick")
                },
                tr("swarm.start")
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny danger",
                  disabled: Boolean(pending),
                  onClick: /* @__PURE__ */ __name(() => proposals.discard([member.name]), "onClick")
                },
                tr("swarm.reject")
              )
            )
          )
        )
      ) : null,
      addOpen ? h(
        "div",
        { className: "am-swarm-start", style: { padding: "10px", gap: "8px" } },
        h(
          "div",
          { className: "am-slot-grid" },
          h(
            "label",
            { className: "am-field" },
            "Agent",
            h(
              "select",
              {
                className: "am-select",
                value: effectiveAddAdapterId,
                onChange: /* @__PURE__ */ __name((e) => {
                  setNewAdapterId(e.target.value);
                  setNewModel("");
                  setNewEffort("");
                }, "onChange")
              },
              ...readyAdapters.map(
                (a) => h("option", { key: a.id, value: a.id }, displayAdapterName(a.id, a.title))
              )
            )
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.memberNameOptional"),
            h("input", {
              className: "am-input",
              value: newName,
              placeholder: tr("swarm.memberNamePlaceholder"),
              onChange: /* @__PURE__ */ __name((e) => setNewName(e.target.value), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            tr("chat.model"),
            addCaps.models && addCaps.models.options.length > 0 ? h(
              "select",
              {
                className: "am-select",
                value: newModel,
                onChange: /* @__PURE__ */ __name((e) => setNewModel(e.target.value), "onChange")
              },
              h("option", { value: "" }, tr("swarm.followDefaultModel")),
              ...renderSelectOptions(addCaps.models.options)
            ) : h("input", {
              className: "am-input",
              value: newModel,
              placeholder: tr("swarm.leaveEmptyDefault"),
              onChange: /* @__PURE__ */ __name((e) => setNewModel(e.target.value), "onChange")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.reasoningEffort"),
            addCaps.efforts && addCaps.efforts.options.length > 0 ? h(
              "select",
              {
                className: "am-select",
                value: newEffort,
                onChange: /* @__PURE__ */ __name((e) => setNewEffort(e.target.value), "onChange")
              },
              h("option", { value: "" }, tr("swarm.followDefault")),
              ...addCaps.efforts.options.map(
                (o) => h("option", { key: o.id, value: o.id }, localizeOption(EFFORT_LABELS, o.id, o.label))
              )
            ) : h("input", {
              className: "am-input",
              value: newEffort,
              disabled: true,
              placeholder: tr("swarm.cliNotProvided")
            })
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.permission"),
            h(
              "select",
              {
                className: "am-select",
                value: newPerm,
                onChange: /* @__PURE__ */ __name((e) => setNewPerm(e.target.value), "onChange")
              },
              h("option", { value: "workspace_full" }, tr("common.modeFullAccess")),
              h("option", { value: "read_only" }, tr("common.policyReadOnlyShort"))
            )
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.workspace"),
            h(
              "select",
              {
                className: "am-select",
                value: newWs,
                onChange: /* @__PURE__ */ __name((e) => setNewWs(e.target.value), "onChange")
              },
              h("option", { value: "worktree" }, tr("chat.wsIsolatedTitle")),
              h("option", { value: "inherit" }, tr("chat.wsInheritTitle"))
            )
          ),
          h(
            "label",
            { className: "am-field" },
            tr("swarm.parentNode"),
            h(
              "select",
              {
                className: "am-select",
                "data-role": "spawn-parent",
                value: effectiveParent,
                title: tr("swarm.parentNodeTitle"),
                onChange: /* @__PURE__ */ __name((e) => setNewParent?.(e.target.value), "onChange")
              },
              ...parentCandidates.some((member) => member.name === "coordinator") ? [
                h(
                  "option",
                  { key: "coordinator", value: "coordinator" },
                  tr("swarm.coordinatorOption")
                )
              ] : [],
              ...parentCandidates.filter((member) => member.name !== "coordinator").map(
                (member) => h(
                  "option",
                  { key: member.name, value: member.name },
                  `@${member.name} · ${depthLabel(member.depth)}`
                )
              )
            )
          )
        ),
        h(
          "label",
          { className: "am-field" },
          tr("swarm.taskDescription"),
          h("textarea", {
            className: "am-input am-swarm-goal",
            rows: 2,
            value: newBrief,
            placeholder: tr("swarm.taskDescriptionPlaceholder"),
            onChange: /* @__PURE__ */ __name((e) => setNewBrief(e.target.value), "onChange")
          })
        ),
        h(
          "div",
          { className: "am-footer-bar" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny primary",
              disabled: Boolean(pending) || !effectiveAddAdapterId || !newBrief.trim(),
              title: proposals.autonomyMode === "autonomous" ? tr("swarm.dispatchNowHint") : tr("swarm.dispatchSupervisedHint"),
              onClick: /* @__PURE__ */ __name(() => void spawnNewMember(), "onClick")
            },
            pending === tr("swarm.dispatchMember") ? tr("swarm.dispatching") : proposals.autonomyMode === "autonomous" ? tr("swarm.dispatchNow") : tr("swarm.submitDraft")
          )
        )
      ) : null,
      ...orderedMembers.filter((member) => !proposalNames.has(member.name)).map(
        (member) => h(SwarmMemberCard, {
          key: member.name,
          s,
          swarmId: swarm3.id,
          member,
          detail,
          compact: false,
          // Focus owns the highlight: the roster marks the same member the left pane shows.
          selected: inspectedMember?.name === member.name,
          pending,
          coldResumeEnabled,
          selectedVersion: s.selectedMemberVersion(swarm3.id, member.name),
          run,
          onInspect: inspectMember,
          onOpenBoard: openMemberBoard,
          onOpenDiff: openMemberDiff,
          onSelectVersion: selectVersion,
          ...onPause ? { onPause } : {},
          ...onResume ? { onResume } : {},
          ...onAddChild ? { onAddChild } : {},
          ...onDiffMerge ? { onDiffMerge } : {}
        })
      ),
      diffState.text ? h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "4px" } },
        h(
          "div",
          { className: "am-head-row" },
          h("span", { className: "am-notice" }, tr("swarm.worktreeDiffTitle", { member: diffState.member })),
          h(
            "button",
            { type: "button", className: "am-btn tiny", onClick: /* @__PURE__ */ __name(() => setDiffState({ member: "", text: "" }), "onClick") },
            tr("common.collapse")
          )
        ),
        h("pre", { className: "am-diff-box" }, diffState.text)
      ) : null
    );
  }
  __name(SwarmMembersTab, "SwarmMembersTab");

  // packages/dsh-plugin-agent-mesh/ui/src/components/skill-board.ts
  var CONFIDENCE_RANK2 = { confirmed: 0, expected: 1, "scan-only": 2 };
  var CARD_STYLE = {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "10px",
    minWidth: "0",
    overflow: "hidden",
    border: "0.5px solid var(--dsw-alias-border-neutral,rgba(128,128,128,.28))",
    borderRadius: "10px",
    background: "var(--dsw-alias-bg-elevated,rgba(127,127,127,.04))"
  };
  var ROW_STYLE = {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "3px 0",
    minWidth: "0"
  };
  var NAME_STYLE = {
    fontFamily: "var(--am-font-code)",
    fontSize: "var(--am-text-sm)",
    flex: "0 1 auto",
    maxWidth: "46%",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  };
  var DESC_STYLE = {
    fontSize: "var(--am-text-xs)",
    color: "var(--dsw-alias-label-tertiary,#6b7280)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: "1 1 auto",
    minWidth: "0"
  };
  var CATEGORY_DEFS = [
    { id: "project", get label() {
      return tr("skills.groupProject");
    }, hint: ".agents/skills", get empty() {
      return tr("skills.groupProjectEmpty");
    } },
    { id: "global", get label() {
      return tr("skills.groupGlobal");
    }, hint: "~/.agents/skills", get empty() {
      return tr("skills.groupGlobalEmpty");
    } },
    { id: "native", get label() {
      return tr("skills.groupNative");
    }, get hint() {
      return tr("skills.groupNativeHint");
    }, get empty() {
      return tr("skills.groupNativeEmpty");
    } }
  ];
  function classifySkillCategory(skill) {
    if (skill.originScope === "project") return "project";
    if (skill.originScope === "global") return "global";
    return "native";
  }
  __name(classifySkillCategory, "classifySkillCategory");
  function groupCatalogSkills(skills3, query = "") {
    const needle = String(query || "").trim().toLowerCase();
    const buckets = {
      project: [],
      global: [],
      native: []
    };
    for (const skill of skills3) {
      if (needle) {
        const hay = `${skill.displayName} ${skill.rawName} ${skill.description || ""}`.toLowerCase();
        if (!hay.includes(needle)) continue;
      }
      buckets[classifySkillCategory(skill)].push(skill);
    }
    return CATEGORY_DEFS.map((def) => ({
      id: def.id,
      label: def.label,
      hint: def.hint,
      skills: sortSkills(buckets[def.id])
    }));
  }
  __name(groupCatalogSkills, "groupCatalogSkills");
  function renderSkillName(skill) {
    const text = skill.displayName || skill.rawName;
    const colonIdx = text.indexOf(":");
    if (colonIdx <= 0 || colonIdx >= text.length - 1) return text;
    const ns = text.slice(0, colonIdx);
    const rest = text.slice(colonIdx + 1);
    return h(
      React.Fragment,
      null,
      h("span", { className: "am-skill-ns" }, `${ns}:`),
      rest
    );
  }
  __name(renderSkillName, "renderSkillName");
  function sortSkills(skills3) {
    return skills3.slice().sort((a, b) => {
      const rank = (CONFIDENCE_RANK2[a.confidence] ?? 9) - (CONFIDENCE_RANK2[b.confidence] ?? 9);
      if (rank !== 0) return rank;
      const scope = (a.originScope === "project" ? 0 : 1) - (b.originScope === "project" ? 0 : 1);
      if (scope !== 0) return scope;
      return a.displayName.localeCompare(b.displayName);
    });
  }
  __name(sortSkills, "sortSkills");
  function memberCard(member, cwd, onAlign) {
    const entry = readSkillCatalog(member.adapterId, cwd);
    const skills3 = sortSkills(Array.isArray(entry?.skills) ? entry.skills : []);
    const counts = { confirmed: 0, expected: 0, "scan-only": 0 };
    for (const skill of skills3) counts[skill.confidence] = (counts[skill.confidence] || 0) + 1;
    const summary = skills3.length === 0 ? tr("skills.noEntries") : tr("skills.confidenceCounts", { confirmed: counts.confirmed, expected: counts.expected, scanOnly: counts["scan-only"] });
    return h(
      "div",
      { key: member.memberId, style: CARD_STYLE },
      h(
        "div",
        { style: { display: "flex", alignItems: "center", gap: "6px" } },
        h(AgentFace, { adapterId: member.adapterId, size: 16 }),
        h("strong", { style: { fontSize: "var(--am-text-sm)" } }, `@${member.name}`),
        h("span", { className: "am-notice", style: { fontSize: "var(--am-text-xs)" } }, displayAdapterName(member.adapterId)),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            style: { marginLeft: "auto" },
            title: tr("skills.rescanTitle"),
            onClick: /* @__PURE__ */ __name(() => void refreshSkillCatalog(member.adapterId, cwd), "onClick")
          },
          tr("common.refresh")
        )
      ),
      h("div", { className: "am-notice", style: { fontSize: "var(--am-text-xs)" } }, `${summary} · ${shorten(cwd || tr("skills.noWorkDir"), 64)}`),
      skillCatalogStatusNode(member.adapterId, cwd),
      skills3.map(
        (skill) => h(
          "div",
          { key: `${member.memberId}:${skill.rawName}`, style: ROW_STYLE },
          h("span", { style: NAME_STYLE }, skill.displayName),
          h("span", { style: skillTagStyle(skill.confidence) }, SKILL_CONFIDENCE_LABELS[skill.confidence] || skill.confidence),
          skill.originScope ? h("span", { style: SKILL_SCOPE_STYLE }, SKILL_SCOPE_LABELS[skill.originScope] || skill.originScope) : null,
          h("span", { style: DESC_STYLE, title: skill.description || skill.rawName }, skill.description || "—"),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              title: tr("skills.alignTitle", { command: skillInvokeText(skill.rawName) }),
              onClick: /* @__PURE__ */ __name(() => onAlign(member, skill), "onClick")
            },
            tr("skills.align")
          )
        )
      )
    );
  }
  __name(memberCard, "memberCard");
  function SkillBoardTab(props) {
    const s = useMeshStore();
    const { members, cwdFor, onAlign } = props;
    const pairs = members.map((member) => `${member.adapterId}\0${cwdFor(member)}`);
    const pairKey = pairs.join("");
    React.useEffect(() => {
      for (const member of members) {
        const cwd = cwdFor(member);
        if (member.adapterId && cwd) void ensureSkillCatalog(member.adapterId, cwd);
      }
    }, [pairKey]);
    return h(
      "div",
      { className: "am-dock-body", style: { display: "flex", flexDirection: "column", gap: "8px" } },
      h(
        "div",
        { className: "am-head-row" },
        h("span", { className: "am-notice" }, tr("skills.boardIntro")),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            onClick: /* @__PURE__ */ __name(() => {
              for (const member of members) {
                const cwd = cwdFor(member);
                if (member.adapterId && cwd) void refreshSkillCatalog(member.adapterId, cwd);
              }
            }, "onClick")
          },
          tr("skills.refreshAll")
        )
      ),
      members.length === 0 ? h("span", { className: "am-notice" }, tr("skills.noMembers")) : members.map((member) => memberCard(member, cwdFor(member), onAlign))
    );
  }
  __name(SkillBoardTab, "SkillBoardTab");
  function collectKnownProjects(sessions, swarms, defaultCwd) {
    const options = [];
    const seen = /* @__PURE__ */ new Set();
    const add = /* @__PURE__ */ __name((rawPath, label) => {
      const clean = typeof rawPath === "string" ? rawPath.trim() : "";
      if (!clean) return;
      const key = clean.replace(/[\\/]+$/, "").toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      const base = clean.split(/[\\/]/).filter(Boolean).pop() || clean;
      const text = typeof label === "string" && label.trim() ? label.trim() : base;
      options.push({ path: clean, label: `${text} · ${shorten(clean, 52)}` });
    }, "add");
    const wsSnap = getWorkspacesService()?.list?.getSnapshot?.();
    if (Array.isArray(wsSnap?.items)) {
      for (const item of wsSnap.items) {
        if (item && typeof item === "object") {
          const rec = item;
          add(rec.path ?? rec.cwd, rec.name ?? rec.title);
        }
      }
    }
    const sessSnap = getSessionsService()?.list?.getSnapshot?.();
    const byId = sessSnap?.byId;
    if (byId && typeof byId === "object") {
      for (const entry of Object.values(byId)) {
        if (entry && typeof entry === "object") {
          const rec = entry;
          add(rec.cwd, rec.displayTitle ?? rec.title);
        }
      }
    }
    for (const view of sessions) add(view.session?.cwd);
    for (const entry of swarms) add(entry.swarm?.projectId);
    add(defaultCwd, tr("skills.defaultWorkDir"));
    return options;
  }
  __name(collectKnownProjects, "collectKnownProjects");
  function renderSkillRow(adapterId, skill, showConfidence) {
    return h(
      "div",
      { key: `${adapterId}:${skill.rawName}`, className: "am-skill-row" },
      h(
        "span",
        { className: "am-skill-name", title: skillInvokeText(skill.rawName) || skill.displayName },
        renderSkillName(skill)
      ),
      h(
        "span",
        { className: "am-skill-desc", title: skill.description || skill.rawName },
        skill.description || "—"
      ),
      skill.inputHint || showConfidence ? h(
        "span",
        { className: "am-skill-meta" },
        skill.inputHint ? h("span", { className: "am-tag" }, skill.inputHint) : null,
        showConfidence ? h(
          "span",
          { style: skillTagStyle(skill.confidence) },
          SKILL_CONFIDENCE_LABELS[skill.confidence] || skill.confidence
        ) : null
      ) : null
    );
  }
  __name(renderSkillRow, "renderSkillRow");
  function ProjectSkillCatalogSection() {
    const s = useMeshStore();
    const readyAdapters = s.adapters.filter((adapter) => adapter.found && adapter.enabled);
    const projects = collectKnownProjects(s.sessions, s.swarms, s.settings?.defaultCwd || "");
    const [selectedProject, setSelectedProject] = React.useState("");
    const [customPath, setCustomPath] = React.useState("");
    const [selectedAdapterId, setSelectedAdapterId] = React.useState("");
    const [selectedCategory, setSelectedCategory] = React.useState("all");
    const [searchQuery, setSearchQuery] = React.useState("");
    const activeCwd = selectedProject || (projects[0]?.path ?? "") || s.settings?.defaultCwd || "";
    const activeAdapter = readyAdapters.find((adapter) => adapter.id === selectedAdapterId) || readyAdapters[0] || null;
    const adapterKey = readyAdapters.map((adapter) => adapter.id).join(",");
    React.useEffect(() => {
      if (!activeCwd) return;
      for (const adapter of readyAdapters) {
        void ensureSkillCatalog(adapter.id, activeCwd);
      }
    }, [activeCwd, adapterKey]);
    const applyCustomPath = /* @__PURE__ */ __name(() => {
      const next = customPath.trim();
      if (!next) return;
      setSelectedProject(next);
    }, "applyCustomPath");
    const refreshActive = /* @__PURE__ */ __name(() => {
      if (!activeCwd || !activeAdapter) return;
      void refreshSkillCatalog(activeAdapter.id, activeCwd);
    }, "refreshActive");
    const refreshAll = /* @__PURE__ */ __name(() => {
      if (!activeCwd) return;
      for (const adapter of readyAdapters) {
        void refreshSkillCatalog(adapter.id, activeCwd);
      }
    }, "refreshAll");
    const entry = activeAdapter && activeCwd ? readSkillCatalog(activeAdapter.id, activeCwd) : null;
    const allSkills = sortSkills(Array.isArray(entry?.skills) ? entry.skills : []);
    const baseGroups = groupCatalogSkills(allSkills, "");
    const filteredGroups = groupCatalogSkills(allSkills, searchQuery);
    const countsByCategory = {
      project: baseGroups[0]?.skills.length ?? 0,
      global: baseGroups[1]?.skills.length ?? 0,
      native: baseGroups[2]?.skills.length ?? 0
    };
    const confidenceCounts = { confirmed: 0, expected: 0, "scan-only": 0 };
    for (const skill of allSkills) {
      confidenceCounts[skill.confidence] = (confidenceCounts[skill.confidence] || 0) + 1;
    }
    const presentConfidences = ["confirmed", "expected", "scan-only"].filter(
      (key) => confidenceCounts[key] > 0
    );
    const uniformConfidence = presentConfidences.length === 1 ? presentConfidences[0] : null;
    const hasMixedConfidence = presentConfidences.length > 1;
    const trimmedQuery = searchQuery.trim();
    const visibleGroups = selectedCategory === "all" ? filteredGroups.filter((group) => group.skills.length > 0) : filteredGroups.filter((group) => group.id === selectedCategory);
    const totalFiltered = visibleGroups.reduce((sum, group) => sum + group.skills.length, 0);
    const confidenceSummary = allSkills.length === 0 ? tr("skills.noEntries") : uniformConfidence ? tr("skills.totalCount", { count: allSkills.length }) : tr("skills.totalWithConfidence", { count: allSkills.length, confirmed: confidenceCounts.confirmed, expected: confidenceCounts.expected, scanOnly: confidenceCounts["scan-only"] });
    const categoryTabs = [
      { id: "all", label: tr("swarm.filterAll"), count: allSkills.length },
      { id: "project", label: tr("skills.scopeProject"), count: countsByCategory.project },
      { id: "global", label: tr("skills.filterGlobal"), count: countsByCategory.global },
      { id: "native", label: tr("skills.groupNative"), count: countsByCategory.native }
    ];
    return h(
      "div",
      { className: "am-card", "data-role": "project-skill-catalog" },
      h(
        "div",
        { className: "am-head-row" },
        h(
          "div",
          null,
          h("h3", { className: "am-h2" }, tr("skills.catalogTitle")),
          h("p", { className: "am-sub" }, tr("skills.catalogIntro"))
        ),
        h(
          "div",
          { className: "am-row-actions" },
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              "data-action": "refresh-active-skill-catalog",
              disabled: !activeCwd || !activeAdapter,
              onClick: refreshActive
            },
            tr("skills.refreshCurrent")
          ),
          h(
            "button",
            {
              type: "button",
              className: "am-btn tiny",
              disabled: !activeCwd || readyAdapters.length === 0,
              onClick: refreshAll
            },
            tr("skills.refreshAll")
          )
        )
      ),
      h(
        "div",
        { className: "am-skill-project-bar" },
        projects.length > 0 ? h(
          "select",
          {
            className: "am-select",
            "data-role": "skill-project-select",
            value: projects.some((p) => p.path === activeCwd) ? activeCwd : "",
            onChange: /* @__PURE__ */ __name((event) => {
              if (event.target.value) {
                setSelectedProject(event.target.value);
                setCustomPath("");
              }
            }, "onChange")
          },
          !projects.some((p) => p.path === activeCwd) && activeCwd ? h("option", { value: "" }, tr("skills.customCwd", { path: shorten(activeCwd, 56) })) : null,
          ...projects.map(
            (project) => h("option", { key: project.path, value: project.path }, project.label)
          )
        ) : null,
        h("input", {
          className: "am-input",
          "data-role": "skill-project-input",
          value: customPath,
          placeholder: activeCwd ? tr("skills.otherPathPlaceholder") : tr("skills.pathPlaceholder"),
          onChange: /* @__PURE__ */ __name((event) => setCustomPath(event.target.value), "onChange"),
          onKeyDown: /* @__PURE__ */ __name((event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              applyCustomPath();
            }
          }, "onKeyDown")
        }),
        h(
          "button",
          {
            type: "button",
            className: "am-btn tiny",
            "data-action": "apply-skill-project",
            disabled: !customPath.trim(),
            onClick: applyCustomPath
          },
          tr("skills.switchProject")
        )
      ),
      !activeCwd ? h("div", { className: "am-empty-card" }, tr("skills.pickProjectFirst")) : !activeAdapter ? h("div", { className: "am-empty-card" }, tr("skills.noEnabledAgents")) : h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "am-skill-agent-tabs", "data-role": "skill-agent-tabs" },
          ...readyAdapters.map((adapter) => {
            const tabEntry = readSkillCatalog(adapter.id, activeCwd);
            const countLabel = !tabEntry || tabEntry.updatedAt === null ? tr("skills.notCollectedShort") : String(Array.isArray(tabEntry.skills) ? tabEntry.skills.length : 0);
            return h(
              "button",
              {
                key: adapter.id,
                type: "button",
                className: "am-skill-agent-tab",
                "data-role": "skill-agent-tab",
                "data-adapter": adapter.id,
                "data-active": String(activeAdapter.id === adapter.id),
                onClick: /* @__PURE__ */ __name(() => setSelectedAdapterId(adapter.id), "onClick")
              },
              h(AgentFace, { adapterId: adapter.id, size: 16 }),
              h("span", null, displayAdapterName(adapter.id, adapter.title)),
              h("span", { className: "am-skill-count" }, countLabel)
            );
          })
        ),
        h(
          "div",
          {
            className: "am-skill-panel",
            "data-role": "skill-agent-panel",
            "data-adapter": activeAdapter.id
          },
          h(
            "div",
            { className: "am-skill-panel-head" },
            h(
              "div",
              { className: "am-skill-panel-id" },
              h(AgentFace, { adapterId: activeAdapter.id, size: 18 }),
              h("strong", { style: { fontSize: "var(--am-text-md)" } }, displayAdapterName(activeAdapter.id, activeAdapter.title)),
              uniformConfidence ? h(
                "span",
                { style: skillTagStyle(uniformConfidence) },
                SKILL_CONFIDENCE_LABELS[uniformConfidence] || uniformConfidence
              ) : null,
              h(
                "span",
                { className: "am-notice", style: { fontSize: "var(--am-text-sm)" } },
                `${confidenceSummary} · ${shorten(activeCwd, 56)}`
              )
            ),
            h(
              "div",
              { className: "am-skill-search-wrap" },
              h("input", {
                className: "am-input am-skill-search",
                "data-role": "skill-search-input",
                value: searchQuery,
                placeholder: tr("skills.searchPlaceholder"),
                onChange: /* @__PURE__ */ __name((event) => setSearchQuery(event.target.value), "onChange")
              }),
              trimmedQuery ? h(
                "button",
                {
                  type: "button",
                  className: "am-btn tiny",
                  "data-action": "clear-skill-search",
                  onClick: /* @__PURE__ */ __name(() => setSearchQuery(""), "onClick")
                },
                tr("skills.clear")
              ) : null
            )
          ),
          h(
            "div",
            { className: "am-skill-cat-bar", "data-role": "skill-category-tabs" },
            ...categoryTabs.map(
              (cat) => h(
                "button",
                {
                  key: cat.id,
                  type: "button",
                  className: "am-skill-cat-pill",
                  "data-role": "skill-category-tab",
                  "data-category": cat.id,
                  "data-active": String(selectedCategory === cat.id),
                  onClick: /* @__PURE__ */ __name(() => setSelectedCategory(cat.id), "onClick")
                },
                `${cat.label} (${cat.count})`
              )
            )
          ),
          skillCatalogStatusNode(activeAdapter.id, activeCwd),
          selectedCategory === "all" && !trimmedQuery && countsByCategory.project === 0 && allSkills.length > 0 ? h("div", { className: "am-notice", style: { fontSize: "var(--am-text-sm)" } }, tr("skills.noProjectSkills")) : null,
          totalFiltered === 0 ? allSkills.length > 0 ? h(
            "div",
            { className: "am-empty-card" },
            trimmedQuery ? tr("skills.noMatch", { query: trimmedQuery }) : CATEGORY_DEFS.find((def) => def.id === selectedCategory)?.empty || tr("skills.noEntriesDot")
          ) : null : selectedCategory === "all" ? h(
            "div",
            { className: "am-skill-groups" },
            ...visibleGroups.map(
              (group) => h(
                "div",
                { key: group.id, className: "am-skill-group", "data-category": group.id },
                h(
                  "div",
                  { className: "am-skill-group-head" },
                  h("span", { className: "am-skill-group-title" }, tr("skills.groupCount", { label: group.label, count: group.skills.length })),
                  h("span", { className: "am-skill-group-hint" }, group.hint)
                ),
                h(
                  "div",
                  { className: "am-skill-list" },
                  ...group.skills.map(
                    (skill) => renderSkillRow(activeAdapter.id, skill, hasMixedConfidence)
                  )
                )
              )
            )
          ) : h(
            "div",
            { className: "am-skill-list", "data-category": selectedCategory },
            ...(visibleGroups[0]?.skills || []).map(
              (skill) => renderSkillRow(activeAdapter.id, skill, hasMixedConfidence)
            )
          )
        )
      )
    );
  }
  __name(ProjectSkillCatalogSection, "ProjectSkillCatalogSection");

  // packages/dsh-plugin-agent-mesh/ui/src/pages.ts
  function AgentMeshSettingsPage() {
    useMeshStore();
    const [tab, setTab] = React.useState("config");
    return h(
      "div",
      { className: "am-page am-root" },
      h(
        "div",
        null,
        h("h2", { className: "am-h1" }, "Agent Mesh"),
        h("p", { className: "am-sub" }, tr("settings.pageSubtitle"))
      ),
      h(ToastStack),
      h(
        "div",
        { className: "am-tabs" },
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "config"), onClick: /* @__PURE__ */ __name(() => setTab("config"), "onClick") },
          tr("settings.tabAgents")
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "defaults"), onClick: /* @__PURE__ */ __name(() => setTab("defaults"), "onClick") },
          tr("settings.tabDefaults")
        ),
        h(
          "button",
          { type: "button", className: "am-tab", "data-active": String(tab === "skills"), onClick: /* @__PURE__ */ __name(() => setTab("skills"), "onClick") },
          tr("settings.tabSkills")
        )
      ),
      tab === "config" ? h(AgentRoster, {}) : null,
      tab === "defaults" ? h(GlobalDefaultsSection) : null,
      tab === "skills" ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null
    );
  }
  __name(AgentMeshSettingsPage, "AgentMeshSettingsPage");
  function AgentMeshBoardPage() {
    const s = useMeshStore();
    const [tab, setTab] = React.useState("agents");
    const activeSessions = s.sessions.filter((v) => v.session?.status !== "closed");
    return h(
      "div",
      { className: "am-board-scroll am-root" },
      h(
        "div",
        { className: "am-board" },
        h(
          "div",
          { className: "am-head-row" },
          h(
            "div",
            null,
            h("h2", { className: "am-h1" }, tr("host.panel")),
            h("p", { className: "am-sub" }, tr("settings.boardSubtitle"))
          )
        ),
        h(ToastStack),
        s.pendingApprovals.length > 0 ? h(ApprovalQueueRows, { approvals: s.pendingApprovals }) : null,
        h(
          "div",
          { className: "am-tabs" },
          h(
            "button",
            { type: "button", className: "am-tab", "data-active": String(tab === "agents"), onClick: /* @__PURE__ */ __name(() => setTab("agents"), "onClick") },
            tr("settings.tabAgents")
          ),
          h(
            "button",
            { type: "button", className: "am-tab", "data-active": String(tab === "sessions"), onClick: /* @__PURE__ */ __name(() => setTab("sessions"), "onClick") },
            tr("settings.tabActiveSessions", { count: activeSessions.length }),
            s.startup?.active ? tr("settings.tabStartingSuffix", { count: s.startup.active }) : null,
            s.startup?.waiting?.length ? tr("settings.tabQueuedSuffix", { count: s.startup.waiting.length + s.startup.omitted }) : null
          ),
          h(
            "button",
            { type: "button", className: "am-tab", "data-active": String(tab === "swarm"), onClick: /* @__PURE__ */ __name(() => setTab("swarm"), "onClick") },
            tr("settings.tabSwarm", { suffix: s.swarms.length > 0 ? ` (${s.swarms.length})` : "" })
          ),
          h(
            "button",
            { type: "button", className: "am-tab", "data-active": String(tab === "defaults"), onClick: /* @__PURE__ */ __name(() => setTab("defaults"), "onClick") },
            tr("settings.tabDefaults")
          ),
          h(
            "button",
            { type: "button", className: "am-tab", "data-active": String(tab === "skills"), onClick: /* @__PURE__ */ __name(() => setTab("skills"), "onClick") },
            tr("settings.tabSkills")
          )
        ),
        tab === "agents" ? h(AgentRoster, {}) : null,
        tab === "sessions" ? h(StartupActivity) : null,
        tab === "sessions" ? h(ActiveSessionsSection) : null,
        tab === "swarm" ? h(SwarmSection) : null,
        tab === "defaults" ? h(GlobalDefaultsSection) : null,
        tab === "skills" ? h(React.Fragment, null, h(SkillSyncSection), h(ProjectSkillCatalogSection)) : null
      )
    );
  }
  __name(AgentMeshBoardPage, "AgentMeshBoardPage");

  // packages/dsh-plugin-agent-mesh/ui/src/app.ts
  function applyAgentMesh(ctx) {
    setAppCtx(ctx);
    const t = ctx.locale.bind(NS);
    ctx.effect(
      () => ctx.locale.register(NS, hostDictionaries()),
      "agent-mesh: locale dictionaries"
    );
    ctx.effect(
      () => typeof ctx.locale.subscribe === "function" ? ctx.locale.subscribe(() => store.scheduleNotify()) : void 0,
      "agent-mesh: re-render on language switch"
    );
    ctx.effect(() => {
      if (typeof document === "undefined") return void 0;
      const style = document.createElement("style");
      style.textContent = cssTemplate();
      document.head.appendChild(style);
      return () => style.remove();
    }, "agent-mesh: native styles");
    ctx.effect(() => {
      syncTakeover();
      return () => resetTakeover();
    }, "agent-mesh: composer takeover");
    const watchedLists = /* @__PURE__ */ new Set();
    const bindHostList = /* @__PURE__ */ __name((listStore) => {
      if (!listStore?.subscribe || watchedLists.has(listStore)) return void 0;
      watchedLists.add(listStore);
      const onHostChange = /* @__PURE__ */ __name(() => {
        keepRowsVisible();
        pruneDeadBindings();
        store.scheduleNotify();
      }, "onHostChange");
      const unsub = listStore.subscribe(onHostChange);
      onHostChange();
      return () => {
        watchedLists.delete(listStore);
        if (typeof unsub === "function") unsub();
      };
    }, "bindHostList");
    ctx.effect(
      () => bindHostList(ctx.get?.("sessions")?.list),
      "agent-mesh: direct sessions list watcher"
    );
    ctx.effect(
      () => bindHostList(ctx.get?.("workspaces")?.list),
      "agent-mesh: direct workspaces list watcher"
    );
    try {
      ctx.inject?.(["sessions"], (scope) => {
        const sessionsSvc = scope.get?.("sessions") || scope.sessions;
        scope.effect?.(() => {
          setInjectedSessionsSvc(sessionsSvc || null);
          const unbind = bindHostList(sessionsSvc?.list);
          return () => {
            if (injectedSessionsSvc === sessionsSvc) setInjectedSessionsSvc(null);
            unbind?.();
          };
        }, "agent-mesh: sessions list watcher");
      });
      ctx.inject?.(["workspaces"], (scope) => {
        const wsSvc = scope.get?.("workspaces") || scope.workspaces;
        scope.effect?.(() => {
          setInjectedWorkspacesSvc(wsSvc || null);
          const unbind = bindHostList(wsSvc?.list);
          return () => {
            if (injectedWorkspacesSvc === wsSvc) setInjectedWorkspacesSvc(null);
            unbind?.();
          };
        }, "agent-mesh: workspaces list watcher");
      });
      ctx.inject?.(["uiWorkspace"], (scope) => {
        const uiWsSvc = scope.get?.("uiWorkspace") || scope.uiWorkspace;
        scope.effect?.(() => {
          setInjectedUiWorkspaceSvc(uiWsSvc || null);
          return () => {
            if (injectedUiWorkspaceSvc === uiWsSvc) setInjectedUiWorkspaceSvc(null);
          };
        }, "agent-mesh: uiWorkspace binding");
      });
      ctx.inject?.(["layout"], (scope) => {
        const layoutSvc = scope.get?.("layout") || scope.layout;
        scope.effect?.(() => {
          setInjectedLayoutSvc(layoutSvc || null);
          return () => {
            if (injectedLayoutSvc === layoutSvc) setInjectedLayoutSvc(null);
          };
        }, "agent-mesh: layout binding");
      });
    } catch (error) {
      console.warn("[agent-mesh] host session watcher failed:", error);
    }
    try {
      ctx.slots.inject(
        "sidebar.panellist",
        () => ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: "agent-mesh",
            order: 18,
            label: /* @__PURE__ */ __name(() => t("panel"), "label"),
            locale: NS
          },
          AgentMeshNavIcon
        )
      );
      ctx.slots.inject(
        "main",
        () => ctx.slots.register(
          {
            name: "main",
            key: "agent-mesh",
            locale: NS,
            inject: /* @__PURE__ */ __name(() => ({ ctx }), "inject")
          },
          AgentMeshBoardPage
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          {
            name: "settings.section",
            id: "agent-mesh",
            order: 18,
            label: /* @__PURE__ */ __name(() => t("nav"), "label"),
            locale: NS
          },
          AgentMeshSettingsPage
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.slots.inject(
        "sidebar.session.row.leading",
        () => ctx.slots.register(
          {
            name: "sidebar.session.row.leading",
            id: "agent-mesh-logo",
            order: 1,
            inject: /* @__PURE__ */ __name((sessionId) => ({ sessionId }), "inject")
          },
          WorkspaceRowLeading
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.slots.inject(
        "conversation.input.left",
        () => ctx.slots.register(
          {
            name: "conversation.input.left",
            id: "agent-mesh-switch",
            order: 5,
            inject: /* @__PURE__ */ __name((sessionId) => ({ sessionId }), "inject")
          },
          ComposerAgentSwitch
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.inject?.(["sidebarRight"], (scope) => {
        const rightSvc = scope.get?.("sidebarRight") || scope.sidebarRight;
        scope.effect?.(() => {
          setInjectedSidebarRightSvc(rightSvc || null);
          return () => {
            if (injectedSidebarRightSvc === rightSvc) setInjectedSidebarRightSvc(null);
          };
        }, "agent-mesh: sidebarRight binding");
      });
      ctx.inject?.(["sidebarRightTabs"], (scope) => {
        const tabs = scope.get?.("sidebarRightTabs");
        const registerTab = tabs?.register;
        if (!registerTab) return;
        scope.effect?.(
          () => registerTab({
            id: RIGHT_TAB_ID,
            kind: RIGHT_TAB_ID,
            keepMounted: true,
            priority: "extension",
            title: /* @__PURE__ */ __name(() => tr("swarm.boardTitle"), "title")
          }),
          "agent-mesh: right sidebar tab type"
        );
      });
      ctx.slots.inject(
        "sidebar.right.pane.tab.title",
        () => ctx.slots.register(
          {
            name: "sidebar.right.pane.tab.title",
            key: RIGHT_TAB_ID,
            locale: NS,
            inject: /* @__PURE__ */ __name((sessionId) => ({ sessionId }), "inject")
          },
          RightPaneTabTitle
        )
      );
      ctx.slots.inject(
        "sidebar.right.pane.tab",
        () => ctx.slots.register(
          {
            name: "sidebar.right.pane.tab",
            key: RIGHT_TAB_ID,
            locale: NS,
            inject: /* @__PURE__ */ __name((sessionId) => ({ ctx, sessionId }), "inject")
          },
          RightPaneConversation
        )
      );
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
    try {
      ctx.inject?.(["betterSidebar"], (scope) => {
        const sidebar = scope.get?.("betterSidebar") || scope.betterSidebar;
        scope.effect?.(() => {
          setInjectedBetterSidebarSvc(sidebar || null);
          return () => {
            if (injectedBetterSidebarSvc === sidebar) setInjectedBetterSidebarSvc(null);
          };
        }, "agent-mesh: betterSidebar binding");
        const registerTab = sidebar?.registerTab;
        if (!registerTab) return;
        scope.effect?.(
          () => registerTab({
            id: "agent-mesh",
            title: /* @__PURE__ */ __name(() => tr("swarm.boardTitle"), "title"),
            description: /* @__PURE__ */ __name(() => tr("swarm.boardDescription"), "description"),
            icon: /* @__PURE__ */ __name((size) => h(AgentMeshNavIcon, { size }), "icon"),
            order: 35,
            single: true,
            component: /* @__PURE__ */ __name((tabProps) => h(RightPaneConversation, {
              ctx,
              sessionId: tabProps?.scope?.sessionId || tabProps?.sessionId
            }), "component")
          }),
          "agent-mesh: betterSidebar tab"
        );
      });
    } catch (error) {
      console.warn("[agent-mesh] slot registration failed:", error);
    }
  }
  __name(applyAgentMesh, "applyAgentMesh");

  // packages/dsh-plugin-agent-mesh/ui/src/module.ts
  function buildTestables() {
    return {
      store,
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
      ApprovalQueueRows,
      filterSessionApprovals,
      permissionKindLabel,
      summarizeApprovalTitle,
      groupTranscriptItems,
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
      buildSpawnPayload,
      SwarmStartForm,
      SwarmMemberCard,
      SwarmProposalCard,
      SwarmTopology: getSwarmTopology(),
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
      RightPaneSwarm,
      SwarmMemberFocusView,
      SystemWrapperCard,
      SYSTEM_WRAPPER_LABELS,
      splitSystemWrappers,
      summarizeSystemWrapper,
      SwarmGraphTab,
      SwarmBoardTab,
      SwarmObjectiveCard,
      SwarmMembersTab,
      SwarmRecoveredList,
      SwarmWorktreeHealthRows,
      SwarmColdResumeNotice,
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
      MODE_LABELS,
      PERMISSION_POLICY_OPTIONS,
      setSessionPermissionPolicy,
      pruneDeadBindings,
      isDshSessionArchived,
      isDshSessionOpenable,
      openRightPane,
      searchProjectFiles,
      ActiveSessionsSection,
      StartupActivity,
      ToastStack,
      ConnectionIndicator,
      AgentDiscoveryGuide,
      MAX_TOASTS
    };
  }
  __name(buildTestables, "buildTestables");
  function createModule() {
    return {
      inject: ["slots", "locale"],
      apply: applyAgentMesh,
      __testables: buildTestables()
    };
  }
  __name(createModule, "createModule");

  // packages/dsh-plugin-agent-mesh/ui/src/index.ts
  function resolveHostMarkdownText(require2) {
    for (const spec of [
      "@deepseek-ai/dsh-client-ui-primitives/client",
      "@deepseek-ai/dsh-client-ui-primitives"
    ]) {
      try {
        const mod = require2(spec);
        if (mod?.MarkdownText) return mod.MarkdownText;
      } catch (error) {
        console.debug?.(`[agent-mesh] optional host module '${spec}' unavailable:`, error);
      }
    }
    return null;
  }
  __name(resolveHostMarkdownText, "resolveHostMarkdownText");
  var loader = window.__ModuleLoader__;
  if (!loader) {
    throw new Error("[agent-mesh] window.__ModuleLoader__ is missing; the panel must be loaded by DSH");
  }
  loader.load({
    id: "@agent-mesh/dsh-plugin-agent-mesh",
    factory: /* @__PURE__ */ __name((require2) => {
      setReact(require2("react"));
      setHostMarkdownText(resolveHostMarkdownText(require2));
      return createModule();
    }, "factory")
  });
})();
