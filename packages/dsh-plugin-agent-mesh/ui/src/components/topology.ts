/**
 * Interactive layered work-graph topology: SVG edge layer beneath positioned HTML node cards
 * so each member appears once with live status, vendor identity, and in-place direct actions.
 */
import type { AmDomEvent, AmTopoBox, AmTopoEdge, MeshStore } from '../ui-types.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { h, memoComponent } from '../runtime.js';
import { STATUS_LABELS } from '../theme.js';
import { shorten } from './common.js';
import { memberPill, recoveryNode, memberStartup } from './runtime-phase.js';
import { memberSignals } from '../swarm-signals.js';
import type { SwarmDetailView, SwarmMemberGate, SwarmMemberRecord } from '../contracts.js';

export const TOPO_NODE_W = 244;

export const TOPO_NODE_H = 112;

export const TOPO_AVATAR_R = 16;

export const TOPO_GAP_X = 20;

export const TOPO_GAP_Y = 36;

export const TOPO_PAD_X = 12;

export const TOPO_PAD_Y = 12;

export const TOPO_STATUS_META: Record<string, { label: string; color: string }> = {
  working: { label: '工作中', color: '#f59e0b' },
  waiting: { label: '待命中', color: '#22c55e' },
  queued: { label: '等待中', color: '#6b7280' },
  spawning: { label: '启动中', color: '#f59e0b' },
  proposed: { label: '提案待审', color: '#9ca3af' },
  stopped: { label: '已暂停', color: '#f59e0b' },
  failed: { label: '失败', color: '#dc2626' },
  killed: { label: '已终止', color: '#9ca3af' },
};

export interface SwarmTopologyProps {
  id?: string;
  members?: SwarmMemberRecord[];
  edges?: AmTopoEdge[];
  detail?: SwarmDetailView | null;
  s?: MeshStore | null;
  pending?: string;
  coldResumeEnabled?: boolean;
  selectedName?: string;
  onSelectMember?: (name: string) => void;
  onInspectActivity?: (name: string) => void;
  onPause?: (name: string) => void;
  onResume?: (name: string) => void;
  onAddChild?: (name: string) => void;
  onDiffMerge?: (member: SwarmMemberRecord) => void;
  onOpenDiff?: (member: SwarmMemberRecord) => void;
  onRollover?: (name: string) => void;
  onRetire?: (name: string) => void;
  onApproveProposal?: (name: string, mode: 'start' | 'waiting') => void;
  onEditProposal?: (name: string) => void;
  onDeleteProposal?: (name: string) => void;
  onStartParked?: (name: string) => void;
}

function stopClick(event: AmDomEvent | undefined, action: () => void): void {
  event?.stopPropagation?.();
  action();
}

function nodeSummary(
  member: SwarmMemberRecord,
  detail: SwarmDetailView | null | undefined,
  s: MeshStore | null | undefined,
): { kind: string; text: string } {
  if (member.state === 'proposed') {
    return { kind: 'plan', text: member.brief || member.scopeSummary || '待审提案（点击编辑）' };
  }
  const health = detail?.worktreeHealth?.[member.name];
  if (health && health.state !== 'ok') {
    return {
      kind: 'blocked',
      text: `工作树${health.state === 'missing' ? '缺失' : '无效'}：${health.message || '请检查目录'}`,
    };
  }
  if (member.lastError) return { kind: 'blocked', text: `错误：${member.lastError}` };
  if (member.state === 'stopped') return { kind: 'paused', text: '已暂停 · 唤醒已屏蔽' };
  if (detail && s) {
    const signals = memberSignals(member, detail, s);
    if (signals.blocked) return { kind: 'blocked', text: signals.blocked };
    if (signals.doing) return { kind: 'doing', text: signals.doing };
    if (signals.waitingFor) return { kind: 'waiting', text: `等待 @${signals.waitingFor}` };
    if (signals.plan) return { kind: 'plan', text: signals.plan };
  }
  if (member.lastSummary) return { kind: 'doing', text: member.lastSummary };
  if (member.role === 'coordinator') return { kind: 'scope', text: '统筹拆解、派发与合流' };
  return { kind: 'scope', text: member.scopeSummary || member.brief || '已就绪' };
}

/** Auto-layered interactive work graph: SVG edges beneath direct-manipulation node cards. */
const SwarmTopologyInner = function SwarmTopology(props: SwarmTopologyProps) {
  const members = props.members || [];
  const edges = props.edges || [];
  if (members.length === 0) return null;

  const rows: SwarmMemberRecord[][] = [];
  for (const member of members) {
    const depth = Number(member.depth) || 0;
    if (!rows[depth]) rows[depth] = [];
    rows[depth].push(member);
  }
  const levels = rows
    .filter(Boolean)
    .map((row) => row.slice().sort((a, b) => a.name.localeCompare(b.name)));
  const innerWidth = Math.max(
    TOPO_NODE_W,
    ...levels.map((row) => row.length * TOPO_NODE_W + (row.length - 1) * TOPO_GAP_X),
  );
  const width = innerWidth + TOPO_PAD_X * 2;
  const height =
    levels.length * TOPO_NODE_H + (levels.length - 1) * TOPO_GAP_Y + TOPO_PAD_Y * 2;
  const boxes = new Map<string, AmTopoBox>();
  levels.forEach((row, rowIndex) => {
    const rowWidth = row.length * TOPO_NODE_W + (row.length - 1) * TOPO_GAP_X;
    const left = TOPO_PAD_X + (innerWidth - rowWidth) / 2;
    row.forEach((member, index) => {
      boxes.set(member.name, {
        x: left + index * (TOPO_NODE_W + TOPO_GAP_X),
        y: TOPO_PAD_Y + rowIndex * (TOPO_NODE_H + TOPO_GAP_Y),
        member,
      });
    });
  });

  const markerId = `am-arrow-${props.id || 'swarm'}`;
  const lines = edges.filter((edge) => boxes.has(edge.from) && boxes.has(edge.to));
  const existingPairs = new Set(lines.map((edge) => edge.pairKey));
  const spawnLinks: Array<{ from: string; to: string; proposed: boolean }> = members
    .filter((member): member is SwarmMemberRecord & { spawnedBy: string } => {
      if (!member.spawnedBy || !boxes.has(member.spawnedBy) || !boxes.has(member.name)) {
        return false;
      }
      const pairKey = [member.spawnedBy, member.name].sort().join('|');
      return !existingPairs.has(pairKey);
    })
    .map((member) => ({
      from: member.spawnedBy,
      to: member.name,
      proposed: member.state === 'proposed',
    }));

  const buildConnectorPath = (from: AmTopoBox, to: AmTopoBox) => {
    const sameRow = from.y === to.y;
    if (sameRow) {
      const cy = from.y + TOPO_NODE_H / 2;
      const leftToRight = from.x < to.x;
      const x1 = leftToRight ? from.x + TOPO_NODE_W + 2 : from.x - 2;
      const x2 = leftToRight ? to.x - 2 : to.x + TOPO_NODE_W + 2;
      const midX = (x1 + x2) / 2;
      return { d: `M ${x1} ${cy} Q ${midX} ${cy - 18}, ${x2} ${cy}`, sameRow: true };
    }
    const down = to.y >= from.y;
    const x1 = from.x + TOPO_NODE_W / 2;
    const y1 = down ? from.y + TOPO_NODE_H : from.y;
    const x2 = to.x + TOPO_NODE_W / 2;
    const y2 = down ? to.y : to.y + TOPO_NODE_H;
    const midY = (y1 + y2) / 2;
    return { d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`, sameRow: false };
  };

  const disabled = Boolean(props.pending);

  return h(
    'div',
    {
      className: 'am-topo-viewport',
      role: 'region',
      'aria-label': '成员信号流拓扑',
    },
    h(
      'div',
      {
        className: 'am-topo-canvas',
        style: { width: `${width}px`, height: `${height}px` },
      },
      h(
        'svg',
        {
          className: 'am-topo am-topo-layer',
          viewBox: `0 0 ${width} ${height}`,
          width: String(width),
          height: String(height),
          'aria-hidden': 'true',
        },
        h(
          'defs',
          null,
          h(
            'marker',
            {
              id: markerId,
              viewBox: '0 0 10 10',
              refX: 8,
              refY: 5,
              markerWidth: 6,
              markerHeight: 6,
              orient: 'auto-start-reverse',
            },
            h('path', { d: 'M0 0L10 5L0 10z', fill: 'currentColor' }),
          ),
        ),
        ...spawnLinks.map((link) => {
          const from = boxes.get(link.from)!;
          const to = boxes.get(link.to)!;
          const { d } = buildConnectorPath(from, to);
          return h(
            'path',
            {
              key: `spawn:${link.from}->${link.to}`,
              className: `am-topo-spawn${link.proposed ? ' proposed' : ''}`,
              d,
            },
            h('title', null, `${link.from} 分发了 ${link.to}`),
          );
        }),
        ...lines.map((edge) => {
          const from = boxes.get(edge.from)!;
          const to = boxes.get(edge.to)!;
          const { d, sameRow } = buildConnectorPath(from, to);
          return h(
            'path',
            {
              key: edge.pairKey,
              className: `am-topo-edge${sameRow ? ' peer' : ''}${edge.paused ? ' paused' : ''}`,
              d,
              'data-pair': edge.pairKey,
              markerEnd: edge.directed ? `url(#${markerId})` : undefined,
            },
            h(
              'title',
              null,
              `${edge.from} ${edge.directed ? '→' : '↔'} ${edge.to} · ${edge.hops} 次往返${
                edge.paused ? ` · 已暂停：${edge.pauseReason || '未知原因'}` : ''
              }`,
            ),
          );
        }),
      ),
      ...[...boxes.values()].map((box) => {
        const member = box.member;
        const st = TOPO_STATUS_META[member.state] || {
          label: STATUS_LABELS[member.state] || String(member.state || ''),
          color: '#9ca3af',
        };
        const isProposed = member.state === 'proposed';
        const isPaused = member.state === 'stopped';
        const isParked =
          member.role !== 'coordinator' && member.state === 'waiting' && !member.sessionId;
        const gate: SwarmMemberGate | null = props.detail?.gates?.[member.name] ?? null;
        const showGreenGate = Boolean(
          gate?.passed && gate.unmerged && member.worktreePath && member.sessionId,
        );
        const health = props.detail?.worktreeHealth?.[member.name];
        const canPause =
          member.role !== 'coordinator' &&
          !isProposed &&
          !isParked &&
          member.state !== 'killed' &&
          member.state !== 'spawning';
        const canAddChild =
          Number(member.depth) < 2 && member.state !== 'killed' && !isProposed;
        const turns = Number(member.sessionTurnCount) || 0;
        const versions = member.sessionHistory ?? [];
        const summary = nodeSummary(member, props.detail, props.s);
        const metaParts = [
          displayAdapterName(member.adapterId),
          member.model ? shorten(member.model, 16) : null,
          turns > 0 && turns < 8 ? `${turns} 轮` : null,
          member.permission === 'read_only' ? '只读' : null,
        ].filter(Boolean);
        const scopeLine =
          member.scopeSummary && member.scopeSummary !== summary.text
            ? member.scopeSummary
            : null;

        const actions: unknown[] = [];
        if (isProposed) {
          if (props.onApproveProposal) {
            actions.push(
              h(
                'button',
                {
                  key: 'approve',
                  type: 'button',
                  className: 'am-btn tiny primary',
                  'data-action': 'approve-node',
                  disabled,
                  onClick: (e: AmDomEvent) =>
                    stopClick(e, () => props.onApproveProposal?.(member.name, 'start')),
                },
                '批准',
              ),
            );
          }
          if (props.onEditProposal) {
            actions.push(
              h(
                'button',
                {
                  key: 'edit',
                  type: 'button',
                  className: 'am-btn tiny',
                  'data-action': 'edit-node',
                  disabled,
                  onClick: (e: AmDomEvent) =>
                    stopClick(e, () => props.onEditProposal?.(member.name)),
                },
                '编辑',
              ),
            );
          }
          if (props.onDeleteProposal) {
            actions.push(
              h(
                'button',
                {
                  key: 'delete',
                  type: 'button',
                  className: 'am-btn tiny danger',
                  'data-action': 'delete-node',
                  disabled,
                  onClick: (e: AmDomEvent) =>
                    stopClick(e, () => props.onDeleteProposal?.(member.name)),
                },
                '删',
              ),
            );
          }
        } else if (isParked) {
          if (props.coldResumeEnabled && props.onResume && recoveryNode(props.detail, member)) {
            actions.push(
              h(
                'button',
                {
                  key: 'cold-resume',
                  type: 'button',
                  className: 'am-btn tiny primary',
                  'data-action': 'resume-cold-member',
                  disabled: disabled || Boolean(memberStartup(props.s, props.detail?.swarm.id, member.name)) || props.detail?.memberPhases?.[member.name] === 'starting',
                  onClick: (e: AmDomEvent) => stopClick(e, () => props.onResume?.(member.name)),
                },
                '继续',
              ),
            );
          } else if (props.onStartParked) {
            actions.push(
              h(
                'button',
                {
                  key: 'start-parked',
                  type: 'button',
                  className: 'am-btn tiny primary',
                  'data-action': 'start-parked-node',
                  disabled,
                  onClick: (e: AmDomEvent) =>
                    stopClick(e, () => props.onStartParked?.(member.name)),
                },
                '启动',
              ),
            );
          }
        } else {
          if (canPause && (isPaused ? props.onResume : props.onPause)) {
            actions.push(
              h(
                'button',
                {
                  key: 'toggle-pause',
                  type: 'button',
                  className: isPaused ? 'am-btn tiny primary' : 'am-btn tiny',
                  'data-role': isPaused ? 'resume' : 'pause',
                  disabled,
                  title: isPaused ? '恢复待命并续推挂起消息' : '暂停该成员并取消当前回合',
                  onClick: (e: AmDomEvent) =>
                    stopClick(e, () =>
                      isPaused ? props.onResume?.(member.name) : props.onPause?.(member.name),
                    ),
                },
                isPaused ? '继续' : '暂停',
              ),
            );
          }
          if (canAddChild && props.onAddChild) {
            actions.push(
              h(
                'button',
                {
                  key: 'add-child',
                  type: 'button',
                  className: 'am-btn tiny',
                  'data-role': 'add-child',
                  disabled,
                  title: `以 @${member.name} 为上级新增子节点`,
                  onClick: (e: AmDomEvent) => stopClick(e, () => props.onAddChild?.(member.name)),
                },
                '+ 子节点',
              ),
            );
          }
          if (showGreenGate && props.onDiffMerge) {
            actions.push(
              h(
                'button',
                {
                  key: 'diff-merge',
                  type: 'button',
                  className: 'am-btn tiny primary',
                  'data-role': 'diff-merge',
                  disabled,
                  title: '查看 Diff 并执行安全合并预检',
                  onClick: (e: AmDomEvent) => stopClick(e, () => props.onDiffMerge?.(member)),
                },
                'Diff & 合并',
              ),
            );
          } else if (
            props.selectedName === member.name &&
            member.branch &&
            member.sessionId &&
            props.onOpenDiff
          ) {
            actions.push(
              h(
                'button',
                {
                  key: 'diff',
                  type: 'button',
                  className: 'am-btn tiny',
                  'data-role': 'open-diff',
                  disabled,
                  title: '查看该成员工作树 Diff',
                  onClick: (e: AmDomEvent) => stopClick(e, () => props.onOpenDiff?.(member)),
                },
                'Diff',
              ),
            );
          }
          if (
            props.selectedName === member.name &&
            member.role !== 'coordinator' &&
            member.state !== 'killed'
          ) {
            if (props.onRollover) {
              actions.push(
                h(
                  'button',
                  {
                    key: 'rollover',
                    type: 'button',
                    className: 'am-btn tiny',
                    'data-role': 'rollover',
                    disabled,
                    title: '开启新上下文会话（保留工作树与改动，旧会话存档可回看）',
                    onClick: (e: AmDomEvent) => stopClick(e, () => props.onRollover?.(member.name)),
                  },
                  '新会话',
                ),
              );
            }
            if (props.onRetire) {
              actions.push(
                h(
                  'button',
                  {
                    key: 'retire',
                    type: 'button',
                    className: 'am-btn tiny danger',
                    'data-role': 'retire',
                    disabled,
                    title: '停止该成员及其子 Agent（保留工作树）',
                    onClick: (e: AmDomEvent) => stopClick(e, () => props.onRetire?.(member.name)),
                  },
                  '移除',
                ),
              );
            }
          }
        }

        return h(
          'div',
          {
            key: member.name,
            role: 'button',
            tabIndex: 0,
            className: 'am-topo-node',
            style: {
              left: `${box.x}px`,
              top: `${box.y}px`,
              width: `${TOPO_NODE_W}px`,
              minHeight: `${TOPO_NODE_H}px`,
            },
            'data-role': member.role,
            'data-depth': String(member.depth ?? 0),
            'data-state': member.state,
            'data-adapter': member.adapterId,
            'data-clickable': String(Boolean(props.onSelectMember)),
            'data-selected': String(props.selectedName === member.name),
            'data-proposed': String(isProposed),
            'data-paused': String(isPaused),
            'data-gate': showGreenGate ? 'passed' : gate ? 'failed' : undefined,
            ...(health && health.state !== 'ok' ? { 'data-health': health.state } : {}),
            title: `@${member.name} · d${member.depth} · ${displayAdapterName(member.adapterId)}${
              member.model ? ` · ${member.model}` : ''
            } · ${st.label}${turns > 0 ? ` · ${turns} 轮` : ''}${
              member.scopeSummary ? `\n分工：${member.scopeSummary}` : ''
            }${member.branch ? `\n分支：${member.branch}` : ''}`,
            onClick: props.onSelectMember
              ? () => props.onSelectMember?.(member.name)
              : undefined,
            onKeyDown: props.onSelectMember
              ? (e: AmDomEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault?.();
                    props.onSelectMember?.(member.name);
                  }
                }
              : undefined,
          },
          h('span', { className: 'am-topo-spine', style: { background: st.color } }),
          h(
            'div',
            { className: 'am-topo-card-head' },
            h(
              'span',
              { className: 'am-topo-avatar-bg' },
              h(AgentFace, { adapterId: member.adapterId, size: 18 }),
            ),
            h(
              'div',
              { className: 'am-topo-card-id' },
              h('span', { className: 'am-topo-name' }, `@${shorten(member.name, 18)}`),
              h('span', { className: 'am-topo-meta' }, metaParts.join(' · ')),
            ),
            versions.length > 1 && props.onInspectActivity
              ? h(
                  'button',
                  {
                    key: 'version',
                    type: 'button',
                    className: 'am-topo-ver-pill',
                    'data-role': 'open-versions',
                    title: `共 ${versions.length} 个会话版本，点击查看历史`,
                    onClick: (e: AmDomEvent) =>
                      stopClick(e, () => props.onInspectActivity?.(member.name)),
                  },
                  `v${member.activeVersion ?? versions.length}`,
                )
              : null,
            h(
              'span',
              { className: 'am-topo-status-pill' },
              h('span', { className: 'am-topo-status-dot', style: { background: st.color } }),
              h('span', { className: 'am-topo-status' }, st.label),
            ),
          ),
          h(
            'div',
            {
              className: 'am-topo-card-summary',
              'data-kind': summary.kind,
              title: summary.text,
            },
            memberPill(props.s, props.detail, member),
            showGreenGate
              ? h('span', { className: 'am-gate-badge', 'data-role': 'gate' }, '门禁通过')
              : null,
            turns >= 8
              ? h(
                  'span',
                  { className: 'am-topo-chip', 'data-tone': 'warn' },
                  `${turns} 轮·建议新会话`,
                )
              : null,
            h('span', { className: 'am-topo-card-summary-text' }, summary.text),
          ),
          scopeLine
            ? h(
                'div',
                { className: 'am-topo-card-scope', title: scopeLine },
                scopeLine,
              )
            : null,
          actions.length > 0 ? h('div', { className: 'am-topo-actions' }, ...actions) : null,
        );
      }),
    ),
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let swarmTopologyMemo: typeof SwarmTopologyInner | null = null;
export function getSwarmTopology(): typeof SwarmTopologyInner {
  return (swarmTopologyMemo ??= memoComponent(SwarmTopologyInner));
}
