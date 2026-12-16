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
import { memberScene } from '../portrait-state.js';
import type { SwarmDetailView, SwarmMemberGate, SwarmMemberRecord } from '../contracts.js';
import { tr } from '../i18n/index.js';

export const TOPO_NODE_W = 264;

export const TOPO_NODE_H = 126;

export const TOPO_AVATAR_R = 18;

export const TOPO_GAP_X = 20;

export const TOPO_GAP_Y = 36;

export const TOPO_PAD_X = 12;

export const TOPO_PAD_Y = 12;

export const TOPO_STATUS_META: Record<string, { label: string; color: string }> = {
  working: { get label() { return tr('swarm.topoWorking'); }, color: '#f59e0b' },
  waiting: { get label() { return tr('swarm.topoStandby'); }, color: '#22c55e' },
  queued: { get label() { return tr('swarm.topoWaiting'); }, color: '#6b7280' },
  spawning: { get label() { return tr('swarm.topoStarting'); }, color: '#f59e0b' },
  proposed: { get label() { return tr('common.statusProposed'); }, color: '#9ca3af' },
  stopped: { get label() { return tr('common.statusPaused'); }, color: '#f59e0b' },
  failed: { get label() { return tr('common.statusFailed'); }, color: '#dc2626' },
  killed: { get label() { return tr('common.statusKilled'); }, color: '#9ca3af' },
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
  idleFoldExpanded?: boolean;
  onToggleIdleFold?: () => void;
}

const IDLE_FOLD_THRESHOLD = 3;

interface AmTopoFoldBox {
  id: string;
  x: number;
  y: number;
  members: SwarmMemberRecord[];
}

function isFoldableIdleMember(
  member: SwarmMemberRecord,
  detail: SwarmDetailView | null | undefined,
  postedSenders: Set<string>,
  edgePeers: Set<string>,
  selectedName: string | undefined,
): boolean {
  if (!detail) return false;
  if (member.role === 'coordinator') return false;
  if (member.state !== 'waiting' || !member.sessionId) return false;
  if (member.name === selectedName || Boolean(member.lastError)) return false;
  if ((Number(member.sessionTurnCount) || 0) > 0) return false;
  if (postedSenders.has(member.name) || edgePeers.has(member.name)) return false;
  const gate = detail.gates?.[member.name];
  if (gate?.passed && gate.unmerged) return false;
  const health = detail.worktreeHealth?.[member.name];
  if (health && health.state !== 'ok') return false;
  return true;
}

function formatFoldAdapterSummary(members: readonly SwarmMemberRecord[]): string {
  const counts = new Map<string, number>();
  for (const member of members) {
    const label = displayAdapterName(member.adapterId);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, count]) => `${count} ${label}`)
    .join(' · ');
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
    return { kind: 'plan', text: member.brief || member.scopeSummary || tr('swarm.proposalClickToEdit') };
  }
  const health = detail?.worktreeHealth?.[member.name];
  if (health && health.state !== 'ok') {
    return {
      kind: 'blocked',
      text: tr('swarm.topoWorktreeHealth', {
        problem: health.state === 'missing' ? tr('swarm.worktreeMissing') : tr('swarm.worktreeInvalid'),
        detail: health.message || tr('swarm.topoCheckDirectory'),
      }),
    };
  }
  if (member.lastError) return { kind: 'blocked', text: tr('swarm.signalError', { error: member.lastError }) };
  if (member.state === 'stopped') return { kind: 'paused', text: tr('swarm.pausedWakeBlocked') };
  if (detail && s) {
    const signals = memberSignals(member, detail, s);
    if (signals.blocked) return { kind: 'blocked', text: signals.blocked };
    if (signals.doing) return { kind: 'doing', text: signals.doing };
    if (signals.waitingFor) return { kind: 'waiting', text: tr('swarm.waitingForMember', { member: signals.waitingFor }) };
    if (signals.plan) return { kind: 'plan', text: signals.plan };
  }
  if (member.lastSummary) return { kind: 'doing', text: member.lastSummary };
  if (member.role === 'coordinator') return { kind: 'scope', text: tr('swarm.coordinatorRole') };
  return { kind: 'scope', text: member.scopeSummary || member.brief || tr('swarm.ready') };
}

/** Auto-layered interactive work graph: SVG edges beneath direct-manipulation node cards. */
const SwarmTopologyInner = function SwarmTopology(props: SwarmTopologyProps) {
  const members = props.members || [];
  const edges = props.edges || [];
  if (members.length === 0) return null;

  const postedSenders = new Set<string>();
  for (const post of props.detail?.board || []) {
    if (post.sender) postedSenders.add(post.sender);
  }
  const edgePeers = new Set<string>();
  for (const edge of edges) {
    if (edge.from) edgePeers.add(edge.from);
    if (edge.to) edgePeers.add(edge.to);
  }

  const rows: SwarmMemberRecord[][] = [];
  for (const member of members) {
    const depth = Number(member.depth) || 0;
    if (!rows[depth]) rows[depth] = [];
    rows[depth].push(member);
  }
  const levels = rows
    .filter(Boolean)
    .map((row) => row.slice().sort((a, b) => a.name.localeCompare(b.name)));

  let totalFoldable = 0;
  const rowLayouts = levels.map((row, rowIndex) => {
    const foldable = row.filter((member) =>
      isFoldableIdleMember(member, props.detail, postedSenders, edgePeers, props.selectedName),
    );
    if (foldable.length >= IDLE_FOLD_THRESHOLD) {
      totalFoldable += foldable.length;
    }
    if (!props.idleFoldExpanded && foldable.length >= IDLE_FOLD_THRESHOLD) {
      const foldedSet = new Set(foldable.map((m) => m.name));
      const visible = row.filter((m) => !foldedSet.has(m.name));
      return { visible, folded: foldable, rowIndex };
    }
    return { visible: row, folded: [] as SwarmMemberRecord[], rowIndex };
  });

  const slotCountOf = (layout: { visible: SwarmMemberRecord[]; folded: SwarmMemberRecord[] }) =>
    layout.visible.length + (layout.folded.length > 0 ? 1 : 0);

  const innerWidth = Math.max(
    TOPO_NODE_W,
    ...rowLayouts.map((layout) => {
      const count = slotCountOf(layout);
      return count > 0 ? count * TOPO_NODE_W + (count - 1) * TOPO_GAP_X : TOPO_NODE_W;
    }),
  );
  const width = innerWidth + TOPO_PAD_X * 2;
  const height =
    rowLayouts.length * TOPO_NODE_H + (rowLayouts.length - 1) * TOPO_GAP_Y + TOPO_PAD_Y * 2;
  const boxes = new Map<string, AmTopoBox>();
  const foldBoxes: AmTopoFoldBox[] = [];
  rowLayouts.forEach((layout) => {
    const count = slotCountOf(layout);
    const rowWidth = count * TOPO_NODE_W + Math.max(0, count - 1) * TOPO_GAP_X;
    const left = TOPO_PAD_X + (innerWidth - rowWidth) / 2;
    const y = TOPO_PAD_Y + layout.rowIndex * (TOPO_NODE_H + TOPO_GAP_Y);
    layout.visible.forEach((member, index) => {
      boxes.set(member.name, {
        x: left + index * (TOPO_NODE_W + TOPO_GAP_X),
        y,
        member,
      });
    });
    if (layout.folded.length > 0) {
      foldBoxes.push({
        id: `idle-fold-${layout.rowIndex}`,
        x: left + layout.visible.length * (TOPO_NODE_W + TOPO_GAP_X),
        y,
        members: layout.folded,
      });
    }
  });

  const markerId = `am-arrow-${props.id || 'swarm'}`;
  const latestMarkerId = `${markerId}-latest`;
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

  const foldSpawnLinks: Array<{ from: AmTopoBox; to: AmTopoFoldBox; parentName: string }> = [];
  for (const foldBox of foldBoxes) {
    const seenParents = new Set<string>();
    for (const member of foldBox.members) {
      const parentName = member.spawnedBy;
      if (!parentName || seenParents.has(parentName)) continue;
      const parentBox = boxes.get(parentName);
      if (!parentBox) continue;
      seenParents.add(parentName);
      foldSpawnLinks.push({ from: parentBox, to: foldBox, parentName });
    }
  }

  const buildConnectorPath = (from: { x: number; y: number }, to: { x: number; y: number }) => {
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
      'aria-label': tr('swarm.topologyAria'),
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
          h(
            'marker',
            {
              id: latestMarkerId,
              viewBox: '0 0 10 10',
              refX: 8,
              refY: 5,
              markerWidth: 6,
              markerHeight: 6,
              orient: 'auto-start-reverse',
            },
            h('path', { d: 'M0 0L10 5L0 10z', fill: 'var(--am-accent, #2563eb)' }),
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
            h('title', null, tr('swarm.dispatchedLink', { from: link.from, to: link.to })),
          );
        }),
        ...foldSpawnLinks.map((link) => {
          const { d } = buildConnectorPath(link.from, link.to);
          return h(
            'path',
            {
              key: `spawn-fold:${link.parentName}->${link.to.id}`,
              className: 'am-topo-spawn',
              d,
            },
            h('title', null, tr('swarm.dispatchedStandby', { parent: link.parentName, count: link.to.members.length })),
          );
        }),
        ...lines.map((edge) => {
          const from = boxes.get(edge.from)!;
          const to = boxes.get(edge.to)!;
          const { d, sameRow } = buildConnectorPath(from, to);
          const isLatest = Boolean(edge.latest && !edge.paused);
          const strokeWidth = Number(
            Math.min(4, 1.4 + Math.log2(Math.max(1, edge.hops || 1)) * 0.75).toFixed(2),
          );
          return h(
            'path',
            {
              key: edge.pairKey,
              className: `am-topo-edge${sameRow ? ' peer' : ''}${edge.paused ? ' paused' : ''}${isLatest ? ' latest' : ''}`,
              d,
              strokeWidth,
              'data-pair': edge.pairKey,
              markerEnd: edge.directed
                ? `url(#${isLatest ? latestMarkerId : markerId})`
                : undefined,
            },
            h(
              'title',
              null,
              tr('swarm.edgeTitle', {
                from: edge.from,
                arrow: edge.directed ? '→' : '↔',
                to: edge.to,
                hops: edge.hops,
                latest: isLatest ? tr('swarm.edgeLatestSuffix') : '',
                paused: edge.paused
                  ? tr('swarm.edgePausedSuffix', { reason: edge.pauseReason || tr('swarm.edgeUnknownReason') })
                  : '',
              }),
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
          turns > 0 && turns < 8 ? tr('common.statTurns', { turns }) : null,
          member.permission === 'read_only' ? tr('common.modeReadOnly') : null,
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
                tr('swarm.approve'),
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
                tr('common.edit'),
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
                tr('swarm.deleteShort'),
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
                tr('swarm.continue'),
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
                tr('swarm.start'),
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
                  title: isPaused ? tr('swarm.resumeShortTitle') : tr('swarm.pauseShortTitle'),
                  onClick: (e: AmDomEvent) =>
                    stopClick(e, () =>
                      isPaused ? props.onResume?.(member.name) : props.onPause?.(member.name),
                    ),
                },
                isPaused ? tr('swarm.continue') : tr('swarm.pause'),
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
                  title: tr('swarm.addChildShortTitle', { member: member.name }),
                  onClick: (e: AmDomEvent) => stopClick(e, () => props.onAddChild?.(member.name)),
                },
                tr('swarm.addChild'),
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
                  title: tr('swarm.diffMergeShortTitle'),
                  onClick: (e: AmDomEvent) => stopClick(e, () => props.onDiffMerge?.(member)),
                },
                tr('swarm.diffMerge'),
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
                  title: tr('swarm.memberDiffTitle'),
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
                    title: tr('swarm.rolloverTitle'),
                    onClick: (e: AmDomEvent) => stopClick(e, () => props.onRollover?.(member.name)),
                  },
                  tr('swarm.newSession'),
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
                    title: tr('swarm.stopMemberShortTitle'),
                    onClick: (e: AmDomEvent) => stopClick(e, () => props.onRetire?.(member.name)),
                  },
                  tr('swarm.remove'),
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
            } · ${st.label}${turns > 0 ? tr('swarm.turnsSuffix', { turns }) : ''}${
              member.scopeSummary ? tr('swarm.scopeLine', { scope: member.scopeSummary }) : ''
            }${member.branch ? tr('swarm.branchLine', { branch: member.branch }) : ''}`,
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
            h('span', { className: 'am-topo-avatar-bg' },
              h(AgentFace, { adapterId: member.adapterId, scene: memberScene(props.s, props.detail, member), size: TOPO_AVATAR_R * 2 }),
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
                    title: tr('swarm.versionsTitle', { count: versions.length }),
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
              ? h('span', { className: 'am-gate-badge', 'data-role': 'gate' }, tr('swarm.gatePassedBadge'))
              : null,
            turns >= 8
              ? h(
                  'span',
                  { className: 'am-topo-chip', 'data-tone': 'warn' },
                  tr('swarm.turnsSuggestRollover', { turns }),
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
      ...foldBoxes.map((foldBox) => {
        const namesPreview = foldBox.members.map((m) => `@${m.name}`).join(', ');
        return h(
          'div',
          {
            key: foldBox.id,
            className: 'am-topo-node am-topo-fold',
            'data-role': 'idle-fold',
            style: {
              left: `${foldBox.x}px`,
              top: `${foldBox.y}px`,
              width: `${TOPO_NODE_W}px`,
              height: `${TOPO_NODE_H}px`,
            },
            title: tr('swarm.foldedTitle', { count: foldBox.members.length, names: namesPreview }),
          },
          h('span', { className: 'am-topo-spine', style: { background: '#22c55e' } }),
          h(
            'div',
            { className: 'am-topo-card-head' },
            h(
              'div',
              { className: 'am-topo-card-id' },
              h('span', { className: 'am-topo-name' }, tr('swarm.foldedLabel', { count: foldBox.members.length })),
              h('span', { className: 'am-topo-meta' }, formatFoldAdapterSummary(foldBox.members)),
            ),
          ),
          h(
            'div',
            { className: 'am-topo-card-scope', title: namesPreview },
            shorten(namesPreview, 36),
          ),
          props.onToggleIdleFold
            ? h(
                'div',
                { className: 'am-topo-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'am-btn tiny',
                    'data-action': 'expand-idle-fold',
                    onClick: (e: AmDomEvent) => stopClick(e, () => props.onToggleIdleFold?.()),
                  },
                  tr('swarm.expandCount', { count: foldBox.members.length }),
                ),
              )
            : null,
        );
      }),
    ),
    props.idleFoldExpanded && totalFoldable >= IDLE_FOLD_THRESHOLD && props.onToggleIdleFold
      ? h(
          'div',
          { className: 'am-topo-fold-bar' },
          h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              'data-action': 'collapse-idle-fold',
              onClick: () => props.onToggleIdleFold?.(),
            },
            tr('swarm.foldMembers', { count: totalFoldable }),
          ),
        )
      : null,
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let swarmTopologyMemo: typeof SwarmTopologyInner | null = null;
export function getSwarmTopology(): typeof SwarmTopologyInner {
  return (swarmTopologyMemo ??= memoComponent(SwarmTopologyInner));
}
