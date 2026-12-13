/**
 * the right-pane swarm dock, member signals and directed edges.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import { useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { BoardAgentCapsule, POST_KIND_LABELS, SWARM_COORDINATOR } from './board.js';
import { parseMentionedMembers, sortMembersTree } from './editor.js';
import { extractCaps, localizeOption, renderSelectOptions } from '../config.js';
import { loadSessionDiff } from '../api.js';
import { getSessionsService } from '../host.js';
import { clearBindingAcpSession, closeAcpSessionSafe, getArchivedDshSessionIds, isDshSessionOpenable, openDshSession } from '../actions.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten, StatusPill } from './common.js';
import { EFFORT_LABELS, STATUS_LABELS } from '../theme.js';
import { getSwarmTopology, TOPO_STATUS_META } from './topology.js';
import { getMarkdown } from '../markdown.js';
import { PlanBlock, TranscriptView } from './transcript.js';
import { SkillBoardTab } from './skill-board.js';
import { skillInvokeText } from '../skill-catalog-state.js';
import type { AmSkillCatalogSkill } from '../skill-catalog-state.js';
import type { AmMemberSignals, AmTopoEdge, MeshStore } from '../ui-types.js';
import type { MeshSessionView, SwarmDetailView, SwarmMemberRecord } from '../contracts.js';

interface RightPaneSwarmProps {
  sessionId?: string | null;
}


export function RightPaneSwarm(_props: RightPaneSwarmProps) {
  const s = useMeshStore();
  const [boardFilter, setBoardFilter] = React.useState('all');
  const [boardMember, setBoardMember] = React.useState<string | null>('');
  const [boardQuery, setBoardQuery] = React.useState('');
  const [postText, setPostText] = React.useState('');
  const [postTarget, setPostTarget] = React.useState(SWARM_COORDINATOR);
  const [pending, setPending] = React.useState('');
  const [diffState, setDiffState] = React.useState({ member: '', text: '' });
  const [addOpen, setAddOpen] = React.useState(false);
  const [newAdapterId, setNewAdapterId] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newModel, setNewModel] = React.useState('');
  const [newEffort, setNewEffort] = React.useState('');
  const [newPerm, setNewPerm] = React.useState('workspace_full');
  const [newWs, setNewWs] = React.useState('worktree');
  const [newBrief, setNewBrief] = React.useState('');
  const [goalExpanded, setGoalExpanded] = React.useState(false);

  React.useEffect(() => {
    void s.refreshSwarms();
  }, []);

  const detail =
    s.swarms.find((entry) => entry.swarm.id === s.rightSwarmId) || s.swarms[0] || null;
  const tab = s.rightSwarmTab || 'graph';
  const setTab = (nextTab: string) => s.setRightPaneState({ tab: nextTab });

  const orderedMembers = detail ? sortMembersTree(detail.members || []) : [];
  // A member's catalog is keyed by adapter plus the directory that CLI actually runs in.
  const memberCwd = (member: SwarmMemberRecord): string => {
    const view = member.sessionId
      ? s.sessions.find((entry) => entry.session?.id === member.sessionId)
      : null;
    if (view?.session?.cwd) return view.session.cwd;
    if (member.worktreePath) return member.worktreePath;
    return s.settings?.defaultCwd || '';
  };
  // Prefill only: the operator still presses 发送, so a stray click cannot spend a member's turn.
  const alignWithSkill = (member: SwarmMemberRecord, skill: AmSkillCatalogSkill): void => {
    const invoke = skillInvokeText(skill.rawName) || skill.displayName;
    setPostTarget(member.name);
    setPostText(`@${member.name} 先用 ${invoke} 与我确认目标与边界，确认后再按分工开始。`);
    setTab('board');
  };
  const inspectedMember =
    orderedMembers.find((m) => m.name === s.rightInspectMember) ||
    orderedMembers.find((m) => m.state === 'working') ||
    orderedMembers[0] ||
    null;

  React.useEffect(() => {
    if (tab === 'activity' && inspectedMember?.sessionId) {
      void s.loadSessionHistory(inspectedMember.sessionId);
    }
  }, [tab, inspectedMember?.sessionId]);

  const readyAdapters = s.adapters.filter((a) => a.found && a.enabled);
  const effectiveAddAdapterId = newAdapterId || readyAdapters[0]?.id || '';
  const addAdapter = readyAdapters.find((a) => a.id === effectiveAddAdapterId) || null;
  const addCaps = extractCaps(addAdapter, null);

  React.useEffect(() => {
    if (addOpen && effectiveAddAdapterId) s.ensureProbed(effectiveAddAdapterId);
  }, [addOpen, effectiveAddAdapterId]);

  const run = async (label: string, action: () => Promise<void>) => {
    if (pending) return;
    setPending(label);
    try {
      await action();
    } catch (error) {
      s.reportServerError(error, `${label}失败`);
    } finally {
      setPending('');
    }
  };

  const inspectMember = (memberName: string, nextTab = 'activity') => {
    s.setRightPaneState({ tab: nextTab, memberName });
    const target = orderedMembers.find((m) => m.name === memberName);
    if (target?.sessionId) void s.loadSessionHistory(target.sessionId);
  };

  const openMemberBoard = (memberName: string) => {
    setBoardMember(memberName);
    setTab('board');
  };

  const openMemberDiff = (member: SwarmMemberRecord) => {
    const memberSessionId = member.sessionId;
    if (!memberSessionId) return;
    void run('读取 Diff', async () => {
      const text = await loadSessionDiff(memberSessionId);
      setDiffState({ member: member.name, text });
    });
  };

  if (!detail) {
    const runningSessions = s.sessions.filter((v) => v.session?.status !== 'closed');
    const listSnap = getSessionsService()?.list?.getSnapshot?.();
    const archivedIds = getArchivedDshSessionIds();
    const closeRunningSession = (view: MeshSessionView, linkedDshId: string) =>
      void run('关闭会话', async () => {
        await closeAcpSessionSafe(view.session.id, { worktree: Boolean(view.worktree) });
        if (linkedDshId && s.bindings[linkedDshId]?.acpSessionId === view.session.id) {
          await clearBindingAcpSession(linkedDshId, s.bindings[linkedDshId]);
        }
        if (s.sseState !== 'open') await s.refreshState();
      });

    return h(
      'div',
      { className: 'am-dock-body' },
      h(
        'div',
        { className: 'am-empty-card' },
        '当前没有进行中的 Swarm 协同。在左侧聊天框点击「⚡ 协同」或输入 /swarm 任务目标 即可一键启动。',
      ),
      runningSessions.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            h('div', { className: 'am-group-title' }, `运行中的 Agent 会话 (${runningSessions.length})`),
            ...runningSessions.map((view) => {
              const linkedDshId = s.findDshSessionByAcpSession(view.session.id);
              const canOpen = Boolean(
                linkedDshId && isDshSessionOpenable(linkedDshId, listSnap, archivedIds),
              );
              const adapterTitle = displayAdapterName(view.session.adapterId);
              const linkedTitle = canOpen
                ? listSnap?.byId?.[linkedDshId]?.displayTitle ||
                  listSnap?.byId?.[linkedDshId]?.title ||
                  s.bindings[linkedDshId]?.title ||
                  ''
                : '';
              const locationText = view.worktree
                ? `工作树 ${view.worktree.branch}`
                : view.session.cwd;
              const hintParts = [];
              if (linkedTitle && linkedTitle !== adapterTitle) hintParts.push(linkedTitle);
              if (locationText) hintParts.push(locationText);
              if (!canOpen) hintParts.push('独立后台会话');

              return h(
                'div',
                {
                  key: view.session.id,
                  className: 'am-tree-row',
                  'data-clickable': canOpen ? 'true' : undefined,
                  title: canOpen ? '点击跳转到关联对话' : '未关联到活跃对话窗口，可直接关闭',
                  onClick: canOpen
                    ? () =>
                        openDshSession(linkedDshId, {
                          adapterId: view.session.adapterId,
                          acpSessionId: view.session.id,
                        })
                    : undefined,
                },
                h(
                  'div',
                  { className: 'am-tree-row-head' },
                  h(
                    'div',
                    { className: 'am-row-title' },
                    h(AgentFace, { adapterId: view.session.adapterId, size: 16 }),
                    adapterTitle,
                    h(StatusPill, { status: view.session.status }),
                  ),
                  h(
                    'div',
                    { className: 'am-tree-row-actions' },
                    canOpen
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-btn tiny',
                            onClick: (e) => {
                              e.stopPropagation();
                              openDshSession(linkedDshId, {
                                adapterId: view.session.adapterId,
                                acpSessionId: view.session.id,
                              });
                            },
                          },
                          '打开',
                        )
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'am-btn tiny danger',
                        disabled: Boolean(pending),
                        onClick: (e) => {
                          e.stopPropagation();
                          closeRunningSession(view, linkedDshId);
                        },
                      },
                      '关闭',
                    ),
                  ),
                ),
                h('div', { className: 'am-row-hint' }, hintParts.join(' · ')),
              );
            }),
          )
        : null,
    );
  }

  const swarm = detail.swarm;
  const budget = detail.budget || { used: 0, limit: 0, remaining: 0 };
  const percent = budget.limit > 0 ? Math.min(100, Math.round((budget.used / budget.limit) * 100)) : 0;
  const warnings = s.swarmWarnings.get(swarm.id) || [];
  const restores = detail.pendingRestores || [];
  const memberByName = new Map(orderedMembers.map((m) => [m.name, m]));
  const depthLabel = (depth: number) => (depth === 0 ? '协调者' : depth === 1 ? '成员' : '子 Agent');

  const sendPost = (targetOverride?: string) =>
    run('发送留言', async () => {
      const body = postText.trim();
      if (!body) return;
      const parsed = parseMentionedMembers(body, detail.members || []);
      const mentions =
        parsed.length > 0
          ? parsed
          : [targetOverride || postTarget || SWARM_COORDINATOR];
      await s.swarmAction(swarm.id, '/send', { body, mentions });
      setPostText('');
    });

  const spawnNewMember = () =>
    run('派发成员', async () => {
      if (!effectiveAddAdapterId || !newBrief.trim()) return;
      const res = await s.spawnSwarmMember(swarm.id, {
        adapterId: effectiveAddAdapterId,
        brief: newBrief.trim(),
        ...(newName.trim() ? { name: newName.trim() } : {}),
        ...(newModel ? { model: newModel } : {}),
        ...(newEffort ? { reasoningEffort: newEffort } : {}),
        permission: newPerm,
        workspaceMode: newWs,
      });
      setNewName('');
      setNewBrief('');
      setAddOpen(false);
      if (res?.name) inspectMember(res.name, 'activity');
    });

  const filteredPosts = (detail.board || []).filter((post) => {
    if (boardFilter === 'attention') {
      const important =
        post.priority === 'urgent' ||
        post.kind === 'blocker' ||
        post.kind === 'question' ||
        post.kind === 'review_request';
      if (!important) return false;
    }
    if (boardMember) {
      const hit =
        post.sender === boardMember ||
        (post.mentions || []).includes(boardMember) ||
        (post.mentions || []).includes('all');
      if (!hit) return false;
    }
    if (boardQuery.trim()) {
      const q = boardQuery.trim().toLowerCase();
      const hay = `#${post.seq} ${post.sender || ''} ${(post.mentions || []).join(' ')} ${post.kind} ${post.body}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const renderMemberCard = (member: SwarmMemberRecord, compact: boolean) => {
    const signals = memberSignals(member, detail, s);
    const lines: Array<[string, string]> = [];
    if (signals.doing) lines.push(['doing', `在做：${signals.doing}`]);
    if (signals.plan) lines.push(['plan', `计划：${signals.plan}`]);
    if (signals.blocked) lines.push(['blocked', signals.blocked]);
    if (signals.waitingFor) lines.push(['waiting', `等 @${signals.waitingFor}`]);
    if (member.lastError) lines.push(['blocked', `错误：${member.lastError}`]);

    return h(
      'div',
      {
        key: member.name,
        className: 'am-tree-row',
        'data-depth': String(Math.min(2, Number(member.depth) || 0)),
        'data-selected': String(inspectedMember?.name === member.name && tab === 'activity'),
      },
      h(
        'div',
        { className: 'am-row-main', style: { gap: '8px' } },
        h(AgentFace, { adapterId: member.adapterId, size: 18 }),
        h(
          'div',
          { className: 'am-row-text' },
          h(
            'div',
            { className: 'am-row-title', style: { flexWrap: 'wrap' } },
            `@${member.name}`,
            h('span', { className: 'am-tag' }, depthLabel(member.depth)),
            h(StatusPill, { status: member.state }),
          ),
          h(
            'div',
            { className: 'am-row-hint' },
            [
              displayAdapterName(member.adapterId),
              member.model || null,
              member.reasoningEffort
                ? `推理:${localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort)}`
                : null,
              member.spawnedBy ? `由 @${member.spawnedBy} 分发` : null,
              member.branch ? `工作树 ${member.branch}` : null,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        ),
      ),
      ...lines.map(([kind, text], idx) =>
        h('div', { key: idx, className: 'am-line', 'data-kind': kind, title: text }, text),
      ),
      h(
        'div',
        { className: 'am-ctrl-group', style: { marginTop: '2px' } },
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            onClick: () => inspectMember(member.name, 'activity'),
          },
          '实时过程',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            onClick: () => openMemberBoard(member.name),
          },
          '看板',
        ),
        member.branch && member.sessionId
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                disabled: Boolean(pending),
                onClick: () => openMemberDiff(member),
              },
              'Diff',
            )
          : null,
        !compact && member.role !== 'coordinator' && member.state !== 'killed'
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                disabled: Boolean(pending),
                title: '保留工作树并轮换到全新上下文会话',
                onClick: () =>
                  void run('轮换会话', async () => {
                    await s.swarmAction(
                      swarm.id,
                      `/members/${encodeURIComponent(member.name)}/rollover`,
                      {},
                    );
                    await s.refreshSwarms();
                  }),
              },
              '轮换',
            )
          : null,
        !compact && member.role !== 'coordinator' && member.state !== 'killed'
          ? h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny danger',
                disabled: Boolean(pending),
                title: '停止该成员及其分发的子 Agent（保留工作树）',
                onClick: () =>
                  void run('移除成员', async () => {
                    await s.swarmAction(
                      swarm.id,
                      `/members/${encodeURIComponent(member.name)}/retire`,
                      {},
                    );
                    await s.refreshSwarms();
                  }),
              },
              '移除',
            )
          : null,
      ),
    );
  };

  const inspectedFeed = inspectedMember?.sessionId
    ? s.sessionFeedBySessionId.get(inspectedMember.sessionId) || []
    : [];
  const inspectedActivity = inspectedMember?.sessionId
    ? s.activityBySession.get(inspectedMember.sessionId) || null
    : null;
  const inspectedPlan = inspectedActivity?.plan || [];

  return h(
    React.Fragment,
    null,
    h(
      'div',
      { className: 'am-dock-head' },
      h(
        'div',
        { className: 'am-row-text' },
        s.swarms.length > 1
          ? h(
              'select',
              {
                className: 'am-select',
                value: swarm.id,
                style: { maxWidth: '100%' },
                onChange: (e) => s.setRightPaneState({ swarmId: e.target.value, memberName: null }),
              },
              ...s.swarms.map((entry) =>
                h(
                  'option',
                  { key: entry.swarm.id, value: entry.swarm.id },
                  shorten(entry.swarm.title || entry.swarm.goal || entry.swarm.id, 30),
                ),
              ),
            )
          : h(
              'div',
              { className: 'am-row-title' },
              shorten(swarm.title || swarm.goal || swarm.id, 26),
              h(StatusPill, {
                status: swarm.status,
                title: swarm.attentionReason || STATUS_LABELS[swarm.status] || swarm.status,
              }),
            ),
      ),
      h(
        'div',
        { className: 'am-ctrl-group' },
        h(
          'span',
          { className: 'am-meter', title: `唤醒预算 ${budget.used}/${budget.limit}` },
          h('span', { className: 'am-meter-bar' }, h('span', { className: 'am-meter-fill', style: { width: `${percent}%` } })),
          h('span', null, `${budget.used}/${budget.limit}`),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            disabled: Boolean(pending),
            onClick: () =>
              void run('补充预算', async () => {
                const res = await s.swarmAction(swarm.id, '/refill', {});
                s.patchSwarm(swarm.id, { budget: res.budget, swarm: res.swarm || swarm });
                s.notify();
              }),
          },
          '+20',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny danger',
            disabled: Boolean(pending),
            onClick: () =>
              void run('关闭协同', async () => {
                await s.swarmAction(swarm.id, '/shutdown', {});
                s.swarms = s.swarms.filter((entry) => entry.swarm.id !== swarm.id);
                const coordId = detail.coordinatorSessionId;
                if (coordId) {
                  const linkedDshId = s.findDshSessionByAcpSession(coordId);
                  if (!linkedDshId || !isDshSessionOpenable(linkedDshId)) {
                    await closeAcpSessionSafe(coordId, { worktree: false });
                  }
                }
                s.notify();
              }),
          },
          '关闭',
        ),
      ),
    ),
    ...warnings.map((msg, i) =>
      h('div', { key: i, className: 'am-notice-row', 'data-severity': 'warning' }, msg),
    ),
    restores.length > 0
      ? h(
          'div',
          { className: 'am-restores', title: '关闭协同后自动恢复原默认模型/推理强度' },
          `关闭时将自动恢复 ${restores.length} 项 CLI 持久化偏好`,
        )
      : null,
    h(
      'div',
      { className: 'am-dock-tabs' },
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'graph'), onClick: () => setTab('graph') },
        '协作图',
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'board'), onClick: () => setTab('board') },
        `看板 (${(detail.board || []).length})`,
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'members'), onClick: () => setTab('members') },
        `成员 (${orderedMembers.length})`,
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'activity'), onClick: () => setTab('activity') },
        '实时过程',
      ),
      h(
        'button',
        { type: 'button', className: 'am-tab', 'data-active': String(tab === 'skills'), onClick: () => setTab('skills') },
        '技能',
      ),
    ),
    tab === 'graph'
      ? (() => {
          const goalText = String(swarm.goal || '').trim();
          const charterText = String(swarm.charter || '').trim();
          const goalLong = goalText.length > 160 || goalText.split('\n').length > 3;
          const joinGroups = detail.joinGroups || [];
          const pausedEdges = (detail.edges || []).filter((e) => e.paused).length;
          const workingCount = orderedMembers.filter((m) => m.state === 'working').length;
          const waitingCount = orderedMembers.filter((m) => m.state === 'waiting').length;
          const activeCount = orderedMembers.filter((m) => m.state !== 'killed').length;
          const boardCount = (detail.board || []).length;
          const headSeq = swarm.boardHeadSeq || boardCount;
          return h(
            'div',
            { className: 'am-dock-body' },
            h(
              'div',
              { className: 'am-topo-overview' },
              goalText
                ? h(
                    'div',
                    { className: 'am-topo-section' },
                    h(
                      'div',
                      { className: 'am-topo-section-head' },
                      h('span', { className: 'am-topo-label' }, '协同目标 · Goal'),
                      goalLong
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'am-btn tiny',
                              onClick: () => setGoalExpanded((v) => !v),
                            },
                            goalExpanded ? '收起' : '展开',
                          )
                        : null,
                    ),
                    h(
                      'div',
                      {
                        className: 'am-topo-goal-text',
                        'data-clamped': String(goalLong && !goalExpanded),
                        title: goalText,
                      },
                      goalText,
                    ),
                  )
                : null,
              charterText
                ? h(
                    'div',
                    { className: 'am-topo-section' },
                    h('span', { className: 'am-topo-label' }, '共享契约 · Charter'),
                    h('div', { className: 'am-topo-charter-text' }, charterText),
                  )
                : null,
              h(
                'div',
                { className: 'am-topo-chips' },
                h(
                  'span',
                  {
                    className: 'am-topo-chip',
                    'data-tone': workingCount > 0 ? 'warn' : 'ok',
                  },
                  workingCount > 0
                    ? `工作中 ${workingCount} · 待命 ${waitingCount}`
                    : `活跃成员 ${activeCount}/${orderedMembers.length}`,
                ),
                h('span', { className: 'am-topo-chip' }, `留言 #${headSeq}`),
                ...joinGroups.map((group) =>
                  h(
                    'span',
                    {
                      key: group.id,
                      className: 'am-topo-chip',
                      'data-tone': 'warn',
                      title: `Fork-Join 汇合中：等待 ${(group.pendingMembers || []).join(', ') || '无'}`,
                    },
                    `汇合 ${shorten(group.id, 16)} · 剩 ${(group.pendingMembers || []).length}`,
                  ),
                ),
                pausedEdges > 0
                  ? h(
                      'span',
                      { className: 'am-topo-chip', 'data-tone': 'danger' },
                      `熔断边 ${pausedEdges}`,
                    )
                  : null,
                swarm.attentionReason
                  ? h(
                      'span',
                      { className: 'am-topo-chip', 'data-tone': 'danger' },
                      `需关注：${swarm.attentionReason}`,
                    )
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'am-swarm-card', style: { padding: '14px 10px' } },
              h(getSwarmTopology(), {
                id: `dock-${swarm.id}`,
                members: detail.members || [],
                edges: directedEdges(detail),
                selectedName: inspectedMember?.name || '',
                onSelectMember: (name) => inspectMember(name, 'activity'),
              }),
              h(
                'div',
                { className: 'am-notice', style: { textAlign: 'center' } },
                '点击头像节点或下方分工条目可查看该成员实时过程',
              ),
              orderedMembers.length > 0
                ? h(
                    'div',
                    { className: 'am-topo-roster' },
                    h('span', { className: 'am-topo-label' }, '成员分工与状态'),
                    ...orderedMembers.map((member) => {
                      const st = TOPO_STATUS_META[member.state] || {
                        label: STATUS_LABELS[member.state] || String(member.state || ''),
                        color: '#9ca3af',
                      };
                      const turns = Number(member.sessionTurnCount) || 0;
                      const scopeText =
                        member.role === 'coordinator'
                          ? '统筹目标拆解、派发与结果合流'
                          : member.scopeSummary || '已分配任务（见留言板 brief）';
                      return h(
                        'button',
                        {
                          key: member.name,
                          type: 'button',
                          className: 'am-topo-roster-item',
                          'data-selected': String(inspectedMember?.name === member.name),
                          title: scopeText,
                          onClick: () => inspectMember(member.name, 'activity'),
                        },
                        h('span', {
                          className: 'am-topo-roster-dot',
                          style: { background: st.color },
                        }),
                        h(
                          'span',
                          { className: 'am-topo-roster-main' },
                          h(
                            'span',
                            { className: 'am-topo-roster-top' },
                            h('span', { className: 'am-topo-roster-name' }, `@${member.name}`),
                            h(
                              'span',
                              { className: 'am-topo-roster-meta' },
                              `${st.label} · ${displayAdapterName(member.adapterId)}${
                                member.model ? ` · ${member.model}` : ''
                              }${member.permission === 'read_only' ? ' · 只读' : ''}`,
                            ),
                            turns > 0
                              ? h(
                                  'span',
                                  {
                                    className: 'am-topo-chip',
                                    'data-tone': turns >= 8 ? 'warn' : undefined,
                                  },
                                  turns >= 8 ? `${turns} 轮·建议轮换` : `${turns} 轮`,
                                )
                              : null,
                            member.branch
                              ? h(
                                  'span',
                                  { className: 'am-topo-roster-meta' },
                                  member.branch,
                                )
                              : null,
                          ),
                          h('span', { className: 'am-topo-roster-scope' }, scopeText),
                        ),
                      );
                    }),
                  )
                : null,
            ),
            diffState.text
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                  h(
                    'div',
                    { className: 'am-head-row' },
                    h('span', { className: 'am-notice' }, `@${diffState.member} 工作树 Diff`),
                    h(
                      'button',
                      { type: 'button', className: 'am-btn tiny', onClick: () => setDiffState({ member: '', text: '' }) },
                      '收起',
                    ),
                  ),
                  h('pre', { className: 'am-diff-box' }, diffState.text),
                )
              : null,
          );
        })()
      : null,
    tab === 'board'
      ? h(
          'div',
          { className: 'am-dock-body' },
          h(
            'div',
            { className: 'am-board-toolbar' },
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                'data-on': String(boardFilter === 'all'),
                onClick: () => setBoardFilter('all'),
              },
              '全部',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny',
                'data-on': String(boardFilter === 'attention'),
                onClick: () => setBoardFilter('attention'),
              },
              '需关注',
            ),
            boardMember
              ? (() => {
                  const filterMember = memberByName.get(boardMember);
                  return h(
                    'span',
                    {
                      className: 'am-board-pill',
                      'data-adapter': filterMember?.adapterId || '',
                    },
                    filterMember?.adapterId
                      ? h(AgentFace, { adapterId: filterMember.adapterId, size: 14 })
                      : null,
                    h('span', null, `@${boardMember}`),
                    h(
                      'button',
                      { type: 'button', className: 'am-chip-x', onClick: () => setBoardMember('') },
                      '×',
                    ),
                  );
                })()
              : null,
            h('input', {
              className: 'am-input',
              style: { flex: '1', minWidth: '110px', height: '24px' },
              value: boardQuery,
              placeholder: '搜索留言…',
              onChange: (e) => setBoardQuery(e.target.value),
            }),
          ),
          filteredPosts.length === 0
            ? h('div', { className: 'am-empty-card' }, '没有匹配的留言。')
            : h(
                'div',
                { className: 'am-swarm-board' },
                ...filteredPosts.map((post) => {
                  const senderMember = post.sender ? memberByName.get(post.sender) : null;
                  return h(
                    'div',
                    {
                      key: post.seq,
                      className: 'am-post',
                      'data-kind': post.kind || '',
                      'data-urgent': String(post.priority === 'urgent'),
                    },
                    h(
                      'div',
                      { className: 'am-post-head' },
                      h('span', { className: 'am-post-seq' }, `#${post.seq}`),
                      h(BoardAgentCapsule, {
                        name: post.sender,
                        adapterId: senderMember?.adapterId || '',
                        onClick: post.sender ? () => setBoardMember(post.sender) : undefined,
                      }),
                      h('span', { className: 'am-arrow' }, '→'),
                      ...(post.mentions || []).map((target) => {
                        const targetMember = target !== 'all' ? memberByName.get(target) : null;
                        return h(BoardAgentCapsule, {
                          key: target,
                          name: target,
                          adapterId: targetMember?.adapterId || '',
                          onClick: target !== 'all' ? () => setBoardMember(target) : undefined,
                        });
                      }),
                      h(
                        'span',
                        { className: 'am-post-meta-right' },
                        h(
                          'span',
                          { className: 'am-post-kind', 'data-kind': post.kind || '' },
                          POST_KIND_LABELS[post.kind] || post.kind,
                        ),
                        post.priority === 'urgent' ? h(StatusPill, { tone: 'err', label: '紧急' }) : null,
                      ),
                    ),
                    h('div', { className: 'am-post-body' }, h(getMarkdown(), { text: post.body })),
                  );
                }),
              ),
          h(
            'div',
            { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', marginTop: 'auto', paddingTop: '6px' } },
            h(
              'select',
              {
                className: 'am-select',
                style: { width: '104px', flex: 'none', height: '28px' },
                value: postTarget,
                onChange: (e) => setPostTarget(e.target.value),
              },
              h('option', { value: SWARM_COORDINATOR }, '@coordinator'),
              h('option', { value: 'all' }, '@all'),
              ...orderedMembers
                .filter((m) => m.name !== SWARM_COORDINATOR && m.state !== 'killed')
                .map((m) => h('option', { key: m.name, value: m.name }, `@${m.name}`)),
            ),
            h('input', {
              className: 'am-input',
              style: { flex: '1', minWidth: '80px', height: '28px' },
              value: postText,
              placeholder: '发消息到看板（支持 @成员名）…',
              onChange: (e) => setPostText(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                  e.preventDefault();
                  if (postText.trim()) void sendPost();
                }
              },
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny primary',
                disabled: Boolean(pending) || !postText.trim(),
                onClick: () => void sendPost(),
              },
              '发送',
            ),
          ),
        )
      : null,
    tab === 'skills'
      ? h(SkillBoardTab, {
          members: orderedMembers,
          cwdFor: memberCwd,
          onAlign: alignWithSkill,
        })
      : tab === 'members'
      ? h(
          'div',
          { className: 'am-dock-body' },
          h(
            'div',
            { className: 'am-head-row' },
            h('span', { className: 'am-notice' }, `共 ${orderedMembers.length} 个成员（含分发的子 Agent）`),
            h(
              'button',
              {
                type: 'button',
                className: 'am-btn tiny primary',
                onClick: () => setAddOpen((v) => !v),
              },
              addOpen ? '收起表单' : '＋ 派发新成员',
            ),
          ),
          addOpen
            ? h(
                'div',
                { className: 'am-swarm-start', style: { padding: '10px', gap: '8px' } },
                h(
                  'div',
                  { className: 'am-slot-grid' },
                  h(
                    'label',
                    { className: 'am-field' },
                    'Agent',
                    h(
                      'select',
                      {
                        className: 'am-select',
                        value: effectiveAddAdapterId,
                        onChange: (e) => {
                          setNewAdapterId(e.target.value);
                          setNewModel('');
                          setNewEffort('');
                        },
                      },
                      ...readyAdapters.map((a) =>
                        h('option', { key: a.id, value: a.id }, displayAdapterName(a.id, a.title)),
                      ),
                    ),
                  ),
                  h(
                    'label',
                    { className: 'am-field' },
                    '成员名（可选）',
                    h('input', {
                      className: 'am-input',
                      value: newName,
                      placeholder: '如 frontend / reviewer',
                      onChange: (e) => setNewName(e.target.value),
                    }),
                  ),
                  h(
                    'label',
                    { className: 'am-field' },
                    '模型',
                    addCaps.models && addCaps.models.options.length > 0
                      ? h(
                          'select',
                          {
                            className: 'am-select',
                            value: newModel,
                            onChange: (e) => setNewModel(e.target.value),
                          },
                          h('option', { value: '' }, '跟随默认模型'),
                          ...renderSelectOptions(addCaps.models.options),
                        )
                      : h('input', {
                          className: 'am-input',
                          value: newModel,
                          placeholder: '留空用默认',
                          onChange: (e) => setNewModel(e.target.value),
                        }),
                  ),
                  h(
                    'label',
                    { className: 'am-field' },
                    '推理强度',
                    addCaps.efforts && addCaps.efforts.options.length > 0
                      ? h(
                          'select',
                          {
                            className: 'am-select',
                            value: newEffort,
                            onChange: (e) => setNewEffort(e.target.value),
                          },
                          h('option', { value: '' }, '跟随默认'),
                          ...addCaps.efforts.options.map((o) =>
                            h('option', { key: o.id, value: o.id }, localizeOption(EFFORT_LABELS, o.id, o.label)),
                          ),
                        )
                      : h('input', {
                          className: 'am-input',
                          value: newEffort,
                          disabled: true,
                          placeholder: '该 CLI 未提供',
                        }),
                  ),
                  h(
                    'label',
                    { className: 'am-field' },
                    '权限',
                    h(
                      'select',
                      {
                        className: 'am-select',
                        value: newPerm,
                        onChange: (e) => setNewPerm(e.target.value),
                      },
                      h('option', { value: 'workspace_full' }, '完全访问权限'),
                      h('option', { value: 'read_only' }, '仅只读'),
                    ),
                  ),
                  h(
                    'label',
                    { className: 'am-field' },
                    '工作区',
                    h(
                      'select',
                      {
                        className: 'am-select',
                        value: newWs,
                        onChange: (e) => setNewWs(e.target.value),
                      },
                      h('option', { value: 'worktree' }, '独立工作树'),
                      h('option', { value: 'inherit' }, '当前目录'),
                    ),
                  ),
                ),
                h(
                  'label',
                  { className: 'am-field' },
                  '任务说明',
                  h('textarea', {
                    className: 'am-input am-swarm-goal',
                    rows: 2,
                    value: newBrief,
                    placeholder: '交代该成员负责的具体任务与完成标准…',
                    onChange: (e) => setNewBrief(e.target.value),
                  }),
                ),
                h(
                  'div',
                  { className: 'am-footer-bar' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      disabled: Boolean(pending) || !effectiveAddAdapterId || !newBrief.trim(),
                      onClick: () => void spawnNewMember(),
                    },
                    pending === '派发成员' ? '派发中…' : '立即派发',
                  ),
                ),
              )
            : null,
          ...orderedMembers.map((member) => renderMemberCard(member, false)),
          diffState.text
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                h(
                  'div',
                  { className: 'am-head-row' },
                  h('span', { className: 'am-notice' }, `@${diffState.member} 工作树 Diff`),
                  h(
                    'button',
                    { type: 'button', className: 'am-btn tiny', onClick: () => setDiffState({ member: '', text: '' }) },
                    '收起',
                  ),
                ),
                h('pre', { className: 'am-diff-box' }, diffState.text),
              )
            : null,
        )
      : null,
    tab === 'activity'
      ? h(
          'div',
          { className: 'am-dock-body' },
          h(
            'div',
            { className: 'am-member-strip' },
            ...orderedMembers.map((member) =>
              h(
                'button',
                {
                  key: member.name,
                  type: 'button',
                  className: 'am-member-pill',
                  'data-active': String(inspectedMember?.name === member.name),
                  onClick: () => inspectMember(member.name, 'activity'),
                },
                h(AgentFace, { adapterId: member.adapterId, size: 14 }),
                h('span', null, `@${member.name}`),
                member.depth >= 2 ? h('span', { className: 'am-tag' }, '子') : null,
                h(StatusPill, { status: member.state, dotOnly: true }),
              ),
            ),
          ),
          inspectedMember
            ? h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'am-tree-row', style: { flex: 'none' } },
                  h(
                    'div',
                    { className: 'am-head-row' },
                    h(
                      'div',
                      { className: 'am-row-title' },
                      h(AgentFace, { adapterId: inspectedMember.adapterId, size: 18 }),
                      `@${inspectedMember.name}`,
                      h('span', { className: 'am-tag' }, depthLabel(inspectedMember.depth)),
                      h(StatusPill, { status: inspectedMember.state }),
                    ),
                    inspectedMember.branch && inspectedMember.sessionId
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'am-btn tiny',
                            onClick: () => openMemberDiff(inspectedMember),
                          },
                          'Diff',
                        )
                      : null,
                  ),
                  h(
                    'div',
                    { className: 'am-row-hint' },
                    [
                      displayAdapterName(inspectedMember.adapterId),
                      inspectedMember.model || null,
                      inspectedMember.reasoningEffort
                        ? `推理:${localizeOption(EFFORT_LABELS, inspectedMember.reasoningEffort, inspectedMember.reasoningEffort)}`
                        : null,
                      inspectedMember.spawnedBy ? `由 @${inspectedMember.spawnedBy} 分发` : null,
                      inspectedMember.branch ? `工作树 ${inspectedMember.branch}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                ),
                inspectedPlan.length > 0 ? h(PlanBlock, { entries: inspectedPlan }) : null,
                diffState.member === inspectedMember.name && diffState.text
                  ? h('pre', { className: 'am-diff-box' }, diffState.text)
                  : null,
                inspectedFeed.length > 0
                  ? h(TranscriptView, {
                      messages: inspectedFeed,
                      adapterId: inspectedMember.adapterId,
                      pair: inspectedMember.sessionId || inspectedMember.name,
                      streamScope: inspectedMember.sessionId
                        ? `feed:${inspectedMember.sessionId}`
                        : undefined,
                      className: 'am-mesh-body',
                    })
                  : h(
                      'div',
                      { className: 'am-empty-card' },
                      inspectedMember.sessionId
                        ? '暂无实时输出记录，成员开始工作后会在这里实时流式展示工具调用与回复。'
                        : '该成员尚未建立活动会话。',
                    ),
                h(
                  'div',
                  { className: 'am-ctrl-group', style: { flexWrap: 'nowrap', flex: 'none' } },
                  h('input', {
                    className: 'am-input',
                    style: { flex: '1', minWidth: '100px', height: '28px' },
                    value: postText,
                    placeholder: `直接 @${inspectedMember.name} 追加指令…`,
                    onChange: (e) => setPostText(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) {
                        e.preventDefault();
                        if (postText.trim()) void sendPost(inspectedMember.name);
                      }
                    },
                  }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'am-btn tiny primary',
                      disabled: Boolean(pending) || !postText.trim(),
                      onClick: () => void sendPost(inspectedMember.name),
                    },
                    '发送',
                  ),
                ),
              )
            : null,
        )
      : null,
  );
}


/**
 * What a member is doing, what blocks it and who it waits for. Everything is derived from the
 * snapshot, so a stale row can never claim something the backend has not reported.
 */
export function memberSignals(
  member: SwarmMemberRecord,
  detail: SwarmDetailView,
  s: MeshStore,
): AmMemberSignals {
  const activity = (member.sessionId && s.activityBySession.get(member.sessionId)) || null;
  const planEntry = (activity?.plan || []).find((entry) => entry.status === 'in_progress');
  const approval =
    s.pendingApprovals.find((item) => item.sessionId === member.sessionId) || null;
  const board = detail.board || [];
  const undelivered = board.filter(
    (post) =>
      post.seq > member.deliveredSeq &&
      post.seq <= member.pendingWakeSeq &&
      post.sender !== member.name,
  );
  const lastUndelivered = undelivered[undelivered.length - 1] || null;
  const ownLast = [...board].reverse().find((post) => post.sender === member.name) || null;
  const asksCoordinator =
    member.state === 'waiting' &&
    ownLast &&
    (ownLast.kind === 'question' || ownLast.kind === 'blocker') &&
    (ownLast.mentions || []).includes(SWARM_COORDINATOR);
  return {
    doing: activity?.lastTool?.title || '',
    plan: planEntry?.content || '',
    blocked: approval ? `等待审批：${approval.title}` : asksCoordinator ? '等协调者回复' : '',
    waitingFor: lastUndelivered ? lastUndelivered.sender || '你' : '',
  };
}


/** `edges[]` are undirected pairs; the newest board post between a pair gives the direction. */
export function directedEdges(detail: SwarmDetailView): AmTopoEdge[] {
  const board = detail.board || [];
  const members = new Map<string, SwarmMemberRecord>(
    (detail.members || []).map((member) => [member.name, member] as const),
  );
  const result: AmTopoEdge[] = [];
  for (const edge of detail.edges || []) {
    const [a, b] = String(edge.pairKey || '').split('|');
    if (!a || !b) continue;
    let from = '';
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
      pauseReason: edge.pauseReason || '',
    });
  }
  return result;
}
