/** One member row: its live signals, depth label and the per-member actions. */
import { h } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { depthLabel } from '../swarm-shared.js';
import { shortCommit } from '../swarm-history.js';
import { memberSignals } from '../swarm-signals.js';
import type { SwarmMemberCardProps } from '../swarm-pane-types.js';

export function SwarmMemberCard(props: SwarmMemberCardProps) {
  const {
    s,
    swarmId,
    member,
    detail,
    compact,
    selected,
    pending,
    coldResumeEnabled,
    onResumeCold,
    selectedVersion,
    run,
    onInspect,
    onOpenBoard,
    onOpenDiff,
    onSelectVersion,
  } = props;
  const signals = memberSignals(member, detail, s);
  const versions = member.sessionHistory ?? [];
  const activeVersion = member.activeVersion ?? 1;
  const viewedVersion = versions.some((entry) => entry.version === selectedVersion)
    ? selectedVersion
    : activeVersion;
  const viewed = versions.find((entry) => entry.version === viewedVersion);
  const health = detail.worktreeHealth?.[member.name];
  const lines: Array<[string, string]> = [];
  if (signals.doing) lines.push(['doing', `在做：${signals.doing}`]);
  if (signals.plan) lines.push(['plan', `计划：${signals.plan}`]);
  if (signals.blocked) lines.push(['blocked', signals.blocked]);
  if (signals.waitingFor) lines.push(['waiting', `等 @${signals.waitingFor}`]);
  if (member.lastError) lines.push(['blocked', `错误：${member.lastError}`]);
  if (health && health.state !== 'ok') {
    lines.push([
      'worktree',
      `工作树${health.state === 'missing' ? '缺失' : '无效'}：${health.message || '未提供诊断'}（不会静默改用主目录）`,
    ]);
  }
  if (member.state === 'proposed') lines.push(['plan', `提案：${member.brief || member.scopeSummary || '待审'}`]);
  if (viewed && viewed.version !== activeVersion) {
    lines.push([
      'history',
      `只读回看 v${viewed.version} · commit ${shortCommit(viewed.worktreeCommit)}`,
    ]);
  }

  return h(
    'div',
    {
      key: member.name,
      className: 'am-tree-row',
      'data-depth': String(Math.min(2, Number(member.depth) || 0)),
      'data-selected': String(selected),
      'data-proposed': String(member.state === 'proposed'),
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
      versions.length > 0
        ? h(
            'select',
            {
              className: 'am-select am-version-select',
              style: { maxWidth: '132px', height: '24px' },
              title: '切换会话版本（历史版本只读回看）',
              value: String(viewedVersion),
              onChange: (e) => onSelectVersion(member.name, Number(e.target.value)),
            },
            ...versions.map((entry) =>
              h(
                'option',
                { key: entry.version, value: String(entry.version) },
                `v${entry.version}${entry.version === activeVersion ? ' · 当前' : ' · 只读'}`,
              ),
            ),
          )
        : null,
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          onClick: () => onInspect(member.name, 'activity'),
        },
        '实时过程',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          onClick: () => onOpenBoard(member.name),
        },
        '看板',
      ),
      coldResumeEnabled && member.state === 'waiting' && !member.sessionId
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              'data-action': 'resume-cold-member',
              disabled: Boolean(pending),
              title:
                health && health.state !== 'ok'
                  ? health.message || '工作树异常，继续会被拒绝并给出诊断'
                  : '为该成员创建新 ACP 会话并衔接留言板游标',
              onClick: () => onResumeCold(member.name),
            },
            '继续',
          )
        : null,
      member.branch && member.sessionId
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              disabled: Boolean(pending),
              onClick: () => onOpenDiff(member),
            },
            'Diff',
          )
        : null,
      !compact &&
      member.role !== 'coordinator' &&
      member.state !== 'killed' &&
      member.state !== 'proposed'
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
                    swarmId,
                    `/members/${encodeURIComponent(member.name)}/rollover`,
                    {},
                  );
                  await s.refreshSwarms();
                }),
            },
            '轮换',
          )
        : null,
      !compact &&
      member.role !== 'coordinator' &&
      member.state !== 'killed' &&
      member.state !== 'proposed'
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
                    swarmId,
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
}
