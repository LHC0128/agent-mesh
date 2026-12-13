/**
 * Member-view skill board for the swarm dock: one card per agent, listing what that CLI can
 * actually use right now (confirmed / expected / scan-only) plus a per-skill 'align' action.
 *
 * Read-only against the catalog: the only mutation it triggers is the explicit refresh button,
 * which calls the same POST the composer's status row calls.
 */
import { h, React } from '../runtime.js';
import { useMeshStore } from '../store.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { shorten } from './common.js';
import {
  ensureSkillCatalog,
  readSkillCatalog,
  refreshSkillCatalog,
  skillCatalogStatusNode,
  skillInvokeText,
  skillTagStyle,
  SKILL_CONFIDENCE_LABELS,
  SKILL_SCOPE_LABELS,
  SKILL_SCOPE_STYLE,
} from '../skill-catalog-state.js';
import type { AmSkillCatalogSkill } from '../skill-catalog-state.js';
import type { SwarmMemberRecord } from '../contracts.js';
import type { AmNode } from '../ui-types.js';


const CONFIDENCE_RANK: Record<string, number> = { confirmed: 0, expected: 1, 'scan-only': 2 };


const CARD_STYLE: Record<string, string> = {
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  padding: '10px',
  border: '0.5px solid var(--dsw-alias-border-neutral,rgba(128,128,128,.28))',
  borderRadius: '10px',
  background: 'var(--dsw-alias-bg-elevated,rgba(127,127,127,.04))',
};

const ROW_STYLE: Record<string, string> = {
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
  padding: '3px 0',
};

const NAME_STYLE: Record<string, string> = {
  fontFamily: 'ui-monospace,SFMono-Regular,Consolas,monospace',
  fontSize: '12px',
  flex: 'none',
};

const DESC_STYLE: Record<string, string> = {
  fontSize: '11px',
  color: 'var(--dsw-alias-label-tertiary,#6b7280)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: '1 1 auto',
  minWidth: '0',
};


interface SkillBoardProps {
  members: SwarmMemberRecord[];
  cwdFor: (member: SwarmMemberRecord) => string;
  onAlign: (member: SwarmMemberRecord, skill: AmSkillCatalogSkill) => void;
}


function sortSkills(skills: AmSkillCatalogSkill[]): AmSkillCatalogSkill[] {
  return skills.slice().sort((a, b) => {
    const rank = (CONFIDENCE_RANK[a.confidence] ?? 9) - (CONFIDENCE_RANK[b.confidence] ?? 9);
    if (rank !== 0) return rank;
    // A project skill is nearer than a global one with the same name.
    const scope = (a.originScope === 'project' ? 0 : 1) - (b.originScope === 'project' ? 0 : 1);
    if (scope !== 0) return scope;
    return a.displayName.localeCompare(b.displayName);
  });
}


function memberCard(
  member: SwarmMemberRecord,
  cwd: string,
  onAlign: (member: SwarmMemberRecord, skill: AmSkillCatalogSkill) => void,
): AmNode {
  const entry = readSkillCatalog(member.adapterId, cwd);
  const skills = sortSkills(Array.isArray(entry?.skills) ? entry.skills : []);
  const counts = { confirmed: 0, expected: 0, 'scan-only': 0 } as Record<string, number>;
  for (const skill of skills) counts[skill.confidence] = (counts[skill.confidence] || 0) + 1;
  const summary =
    skills.length === 0
      ? '暂无条目'
      : `已确认 ${counts.confirmed} · 预计 ${counts.expected} · 仅目录 ${counts['scan-only']}`;
  return h(
    'div',
    { key: member.memberId, style: CARD_STYLE },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
      h(AgentFace, { adapterId: member.adapterId, size: 16 }),
      h('strong', { style: { fontSize: '12px' } }, `@${member.name}`),
      h('span', { className: 'am-notice', style: { fontSize: '11px' } }, displayAdapterName(member.adapterId)),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          style: { marginLeft: 'auto' },
          title: '重新扫描该 Agent 在当前目录能看到的 Skill',
          onClick: () => void refreshSkillCatalog(member.adapterId, cwd),
        },
        '刷新',
      ),
    ),
    h('div', { className: 'am-notice', style: { fontSize: '11px' } }, `${summary} · ${shorten(cwd || '（无工作目录）', 64)}`),
    skillCatalogStatusNode(member.adapterId, cwd),
    skills.map((skill) =>
      h(
        'div',
        { key: `${member.memberId}:${skill.rawName}`, style: ROW_STYLE },
        h('span', { style: NAME_STYLE }, skill.displayName),
        h('span', { style: skillTagStyle(skill.confidence) }, SKILL_CONFIDENCE_LABELS[skill.confidence] || skill.confidence),
        skill.originScope
          ? h('span', { style: SKILL_SCOPE_STYLE }, SKILL_SCOPE_LABELS[skill.originScope] || skill.originScope)
          : null,
        h('span', { style: DESC_STYLE, title: skill.description || skill.rawName }, skill.description || '—'),
        h(
          'button',
          {
            type: 'button',
            className: 'am-btn tiny',
            title: `把一条对齐留言预填到看板输入框：${skillInvokeText(skill.rawName)}`,
            onClick: () => onAlign(member, skill),
          },
          '对齐',
        ),
      ),
    ),
  );
}


export function SkillBoardTab(props: SkillBoardProps): AmNode {
  const s = useMeshStore();
  const { members, cwdFor, onAlign } = props;
  const pairs = members.map((member) => `${member.adapterId}\u0000${cwdFor(member)}`);
  const pairKey = pairs.join('\u0001');
  React.useEffect(() => {
    for (const member of members) {
      const cwd = cwdFor(member);
      if (member.adapterId && cwd) void ensureSkillCatalog(member.adapterId, cwd);
    }
    // Re-hydrate only when the set of adapter/cwd pairs changes.
  }, [pairKey]);
  return h(
    'div',
    { className: 'am-dock-body', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
    h(
      'div',
      { className: 'am-head-row' },
      h('span', { className: 'am-notice' }, '每个 Agent 自己通告的可用 Skill；「对齐」只预填留言，不直接发送'),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          onClick: () => {
            for (const member of members) {
              const cwd = cwdFor(member);
              if (member.adapterId && cwd) void refreshSkillCatalog(member.adapterId, cwd);
            }
          },
        },
        '全部刷新',
      ),
    ),
    members.length === 0
      ? h('span', { className: 'am-notice' }, '协同里还没有成员。')
      : members.map((member) => memberCard(member, cwdFor(member), onAlign)),
  );
}
