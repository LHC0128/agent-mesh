/**
 * the right-pane swarm dock: it owns the pane state and composes the tab views.
 * Member rows, the board, the graph and the activity stream live in their own modules.
 */
import { useMeshStore } from '../store.js';
import { h, React } from '../runtime.js';
import { SWARM_COORDINATOR } from './board.js';
import { parseMentionedMembers, sortMembersTree } from './editor.js';
import { extractCaps } from '../config.js';
import { loadSessionDiff } from '../api.js';
import { getSessionsService } from '../host.js';
import {
  clearBindingAcpSession,
  closeAcpSessionSafe,
  getArchivedDshSessionIds,
  isDshSessionOpenable,
  openDshSession,
} from '../actions.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten, StatusPill } from './common.js';
import { STATUS_LABELS } from '../theme.js';
import { AUTONOMY_LABELS } from '../swarm-shared.js';
import { SkillBoardTab } from './skill-board.js';
import { skillInvokeText } from '../skill-catalog-state.js';
import type { AmSkillCatalogSkill } from '../skill-catalog-state.js';
import type { MeshSessionView, SwarmMemberRecord } from '../contracts.js';
import { SwarmActivityTab } from './swarm-activity-tab.js';
import { SwarmBoardTab } from './swarm-board-tab.js';
import { SwarmGraphTab } from './swarm-graph-tab.js';
import { SwarmMembersTab } from './swarm-members-tab.js';
import { SwarmRecoveredList } from './swarm-recovered.js';
import { buildHistoryFeed } from '../swarm-history.js';
import type { RecoveredSwarmView } from '../contracts.js';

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
  const [proposalFeedback, setProposalFeedback] = React.useState('');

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

  // The read-only startup scan only lists interrupted files; this button is the explicit mount.
  const recovered = s.recovered || [];
  const resumeRecovered = (view: RecoveredSwarmView) => {
    void run('恢复到工作图', async () => {
      await s.resumeRecoveredSwarm(view.swarmId);
    });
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
      h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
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
  const proposedMembers = orderedMembers.filter((member) => member.state === 'proposed');
  const parkedMembers = orderedMembers.filter(
    (member) =>
      member.state === 'waiting' && !member.sessionId && Boolean(member.brief),
  );
  const activeMembers = orderedMembers.filter((member) => member.state !== 'proposed');
  const autonomyMode = swarm.autonomyMode || 'autonomous';
  const coldResumeEnabled = Boolean(detail.coldResume);
  const resumeCold = (memberName: string) => {
    void run('继续协作', async () => {
      await s.resumeColdMember(swarm.id, memberName);
      await s.refreshSwarms();
    });
  };

  const proposals = {
    autonomyMode,
    setAutonomyMode: (mode: string) => {
      void run('切换自主度', async () => {
        const res = await s.swarmAction(swarm.id, '/autonomy', { mode });
        s.patchSwarm(swarm.id, { swarm: res.swarm || swarm });
        s.notify();
      });
    },
    pending,
    feedback: proposalFeedback,
    setFeedback: setProposalFeedback,
    proposedMembers,
    parkedMembers,
    approve: (names: string[] | undefined, mode: 'start' | 'waiting') => {
      void run(mode === 'start' ? '批准并启动' : '仅创建停驻', async () => {
        await s.swarmAction(swarm.id, '/proposals/approve', {
          ...(names ? { names } : {}),
          mode,
        });
        await s.refreshSwarms();
      });
    },
    discard: (names: string[] | undefined) => {
      void run('驳回提案', async () => {
        const feedback = proposalFeedback.trim();
        await s.swarmAction(swarm.id, '/proposals/discard', {
          ...(names ? { names } : {}),
          ...(feedback ? { feedback } : {}),
        });
        setProposalFeedback('');
        await s.refreshSwarms();
      });
    },
    startParked: (memberName: string) => {
      void run('启动成员', async () => {
        await s.swarmAction(swarm.id, '/proposals/approve', {
          names: [memberName],
          mode: 'start',
        });
        await s.refreshSwarms();
      });
    },
  };

  const selectedMemberVersion = inspectedMember
    ? s.selectedMemberVersion(swarm.id, inspectedMember.name)
    : 1;
  const versionView = inspectedMember
    ? s.memberHistoryView(swarm.id, inspectedMember.name)
    : null;
  const versionFeed = versionView
    ? buildHistoryFeed(versionView.events, versionView.sessionId)
    : [];

  const selectVersion = (memberName: string, version: number) => {
    s.selectMemberVersion(swarm.id, memberName, version);
    s.setRightPaneState({ tab: 'activity', memberName });
  };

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
      if (res?.state === 'proposed') {
        // A proposal has no session yet, so the activity inspector would be empty.
        setTab('graph');
      } else if (res?.name) {
        inspectMember(res.name, 'activity');
      }
    });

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
          'select',
          {
            className: 'am-select',
            'data-role': 'autonomy',
            value: autonomyMode,
            title: '自主度：全自动直接开工；受控/手动先落成待审提案',
            onChange: (event) => proposals.setAutonomyMode(event.target.value),
          },
          h('option', { value: 'autonomous' }, AUTONOMY_LABELS.autonomous),
          h('option', { value: 'supervised' }, AUTONOMY_LABELS.supervised),
          h('option', { value: 'manual_step' }, AUTONOMY_LABELS.manual_step),
        ),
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
    h(SwarmRecoveredList, { recovered, pending, onResume: resumeRecovered }),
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
        `成员 (${activeMembers.length})`,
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
      ? h(SwarmGraphTab, {
          swarm,
          detail,
          proposals,
          orderedMembers,
          inspectedMember,
          goalExpanded,
          setGoalExpanded,
          diffState,
          setDiffState,
          inspectMember,
          coldResumeEnabled,
          onResumeCold: resumeCold,
        })
      : null,
    tab === 'board'
      ? h(SwarmBoardTab, {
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
        })
      : null,
    tab === 'skills'
      ? h(SkillBoardTab, {
          members: orderedMembers,
          cwdFor: memberCwd,
          onAlign: alignWithSkill,
        })
      : null,
    tab === 'members'
      ? h(SwarmMembersTab, {
          s,
          swarm,
          detail,
          proposals,
          orderedMembers,
          inspectedMember,
          tab,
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
          coldResumeEnabled,
          onResumeCold: resumeCold,
        })
      : null,
    tab === 'activity'
      ? h(SwarmActivityTab, {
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
          diffState,
        })
      : null,
  );
}

export { directedEdges, memberSignals } from '../swarm-signals.js';
