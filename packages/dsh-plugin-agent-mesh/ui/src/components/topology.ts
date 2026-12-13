/**
 * swarm topology geometry and rendering helpers.
 * Moved verbatim from the former single-file panel client; behaviour is unchanged.
 */
import type { AmTopoBox, AmTopoEdge } from '../ui-types.js';
import { displayAdapterName, MARKS, pixelMascotUrl } from '../marks.js';
import { h, memoComponent } from '../runtime.js';
import { STATUS_LABELS } from '../theme.js';
import { shorten } from './common.js';
import type { SwarmMemberRecord } from '../contracts.js';

export const TOPO_NODE_W = 124;

export const TOPO_NODE_H = 104;

export const TOPO_AVATAR_R = 25;

export const TOPO_GAP_X = 24;

export const TOPO_GAP_Y = 48;

export const TOPO_PAD_X = 16;

export const TOPO_PAD_Y = 12;

export const TOPO_STATUS_META: Record<string, { label: string; color: string }> = {
  working: { label: '工作中', color: '#f59e0b' },
  waiting: { label: '待命中', color: '#22c55e' },
  queued: { label: '等待中', color: '#6b7280' },
  spawning: { label: '启动中', color: '#f59e0b' },
  proposed: { label: '提案待审', color: '#9ca3af' },
  failed: { label: '失败', color: '#dc2626' },
  killed: { label: '已终止', color: '#9ca3af' },
};


export interface SwarmTopologyProps {
  id?: string;
  members?: SwarmMemberRecord[];
  edges?: AmTopoEdge[];
  selectedName?: string;
  onSelectMember?: (name: string) => void;
}


/** Layered by depth, circular pixel-mascot avatars with live status indicators and directed links. */


/** Layered by depth, circular pixel-mascot avatars with live status indicators and directed links. */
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
  const shadowId = `am-topo-shadow-${props.id || 'swarm'}`;
  const lines = edges.filter((edge) => boxes.has(edge.from) && boxes.has(edge.to));
  const existingPairs = new Set(lines.map((edge) => edge.pairKey));
  const spawnLinks: Array<{ from: string; to: string }> = members
    .filter(
      (member): member is SwarmMemberRecord & { spawnedBy: string } => {
        if (!member.spawnedBy || !boxes.has(member.spawnedBy) || !boxes.has(member.name)) {
          return false;
        }
        const pairKey = [member.spawnedBy, member.name].sort().join('|');
        return !existingPairs.has(pairKey);
      },
    )
    .map((member) => ({ from: member.spawnedBy, to: member.name }));

  const renderNodeAvatarArt = (adapterId: string, cx: number, cy: number) => {
    const mascotUrl = pixelMascotUrl(adapterId);
    if (mascotUrl) {
      return h('image', {
        href: mascotUrl,
        x: cx - 17,
        y: cy - 17,
        width: 34,
        height: 34,
        className: 'am-topo-mascot',
        preserveAspectRatio: 'xMidYMid meet',
      });
    }
    const id = adapterId === 'dsh-native' ? 'dsh' : adapterId;
    const mark = MARKS[id];
    if (mark?.image) {
      return h('image', {
        href: mark.image,
        x: cx - 14,
        y: cy - 14,
        width: 28,
        height: 28,
      });
    }
    if (mark?.paths) {
      return h(
        'g',
        { transform: `translate(${cx - 12}, ${cy - 12})` },
        ...mark.paths.map((part, idx) => h('path', { key: idx, d: part.d, fill: part.fill })),
      );
    }
    if (mark?.d) {
      return h(
        'g',
        { transform: `translate(${cx - 12}, ${cy - 12})` },
        h('path', { d: mark.d, fill: mark.fill }),
      );
    }
    return h(
      'text',
      { x: cx, y: cy + 5, textAnchor: 'middle', className: 'am-topo-name' },
      String(adapterId || '?').slice(0, 1).toUpperCase(),
    );
  };

  return h(
    'svg',
    {
      className: 'am-topo',
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-label': '成员信号流拓扑',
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
        'filter',
        { id: shadowId, x: '-30%', y: '-30%', width: '160%', height: '170%' },
        h('feDropShadow', {
          dx: 0,
          dy: 2,
          stdDeviation: 3.5,
          floodColor: '#000000',
          floodOpacity: 0.11,
        }),
      ),
    ),
    ...(() => {
      const buildConnectorPath = (from: AmTopoBox, to: AmTopoBox) => {
        const sameRow = from.y === to.y;
        if (sameRow) {
          const cy = from.y + TOPO_AVATAR_R + 4;
          const leftToRight = from.x < to.x;
          const x1 = from.x + TOPO_NODE_W / 2 + (leftToRight ? TOPO_AVATAR_R + 6 : -(TOPO_AVATAR_R + 6));
          const x2 = to.x + TOPO_NODE_W / 2 + (leftToRight ? -(TOPO_AVATAR_R + 6) : TOPO_AVATAR_R + 6);
          const midX = (x1 + x2) / 2;
          return { d: `M ${x1} ${cy} Q ${midX} ${cy - 14}, ${x2} ${cy}`, sameRow: true };
        }
        const down = to.y >= from.y;
        const x1 = from.x + TOPO_NODE_W / 2;
        const y1 = down ? from.y + TOPO_NODE_H - 2 : from.y + 2;
        const x2 = to.x + TOPO_NODE_W / 2;
        const y2 = down ? to.y + 2 : to.y + TOPO_NODE_H - 2;
        const midY = (y1 + y2) / 2;
        return { d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`, sameRow: false };
      };
      return [
        ...spawnLinks.map((link) => {
          const from = boxes.get(link.from)!;
          const to = boxes.get(link.to)!;
          const { d } = buildConnectorPath(from, to);
          return h(
            'path',
            {
              key: `spawn:${link.from}->${link.to}`,
              className: 'am-topo-spawn',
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
      ];
    })(),
    ...[...boxes.values()].map((box) => {
      const cx = box.x + TOPO_NODE_W / 2;
      const cy = box.y + TOPO_AVATAR_R + 4;
      const st: { label: string; color: string } = TOPO_STATUS_META[box.member.state] || {
        label: STATUS_LABELS[box.member.state] || String(box.member.state || ''),
        color: '#9ca3af',
      };
      const statusApproxHalf = (st.label.length * 11.5 + 14) / 2;
      return h(
        'g',
        {
          key: box.member.name,
          className: 'am-topo-node',
          'data-role': box.member.role,
          'data-depth': String(box.member.depth ?? 0),
          'data-state': box.member.state,
          'data-adapter': box.member.adapterId,
          'data-clickable': String(Boolean(props.onSelectMember)),
          'data-selected': String(props.selectedName === box.member.name),
          onClick: props.onSelectMember
            ? () => props.onSelectMember?.(box.member.name)
            : undefined,
        },
        h(
          'title',
          null,
          `@${box.member.name} · d${box.member.depth} · ${displayAdapterName(box.member.adapterId)}${
            box.member.model ? ` · ${box.member.model}` : ''
          } · ${st.label}${
            box.member.sessionTurnCount ? ` · ${box.member.sessionTurnCount} 轮` : ''
          }${box.member.scopeSummary ? `\n分工：${box.member.scopeSummary}` : ''}${
            box.member.branch ? `\n分支：${box.member.branch}` : ''
          }`,
        ),
        h('circle', {
          className: 'am-topo-avatar-bg',
          cx,
          cy,
          r: TOPO_AVATAR_R,
          filter: `url(#${shadowId})`,
        }),
        renderNodeAvatarArt(box.member.adapterId, cx, cy),
        h(
          'text',
          {
            className: 'am-topo-name',
            x: cx,
            y: box.y + 72,
            textAnchor: 'middle',
          },
          `@${shorten(box.member.name, 14)}`,
        ),
        h('circle', {
          className: 'am-topo-status-dot',
          cx: cx - statusApproxHalf + 4,
          cy: box.y + 86.5,
          r: 3.5,
          fill: st.color,
        }),
        h(
          'text',
          {
            className: 'am-topo-status',
            x: cx + 6,
            y: box.y + 90,
            textAnchor: 'middle',
          },
          st.label,
        ),
      );
    }),
  );
};

// Lazy memo: React only exists after the host factory calls setReact(), so wrapping eagerly at
// module scope would touch React before it is set. The wrapper is created on first use instead.
let swarmTopologyMemo: typeof SwarmTopologyInner | null = null;
export function getSwarmTopology(): typeof SwarmTopologyInner {
  return (swarmTopologyMemo ??= memoComponent(SwarmTopologyInner));
}

