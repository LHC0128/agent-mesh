/** One member row: its live signals, depth label, gate evidence and the per-member actions. */
import { h } from '../runtime.js';
import { AgentFace, displayAdapterName } from '../marks.js';
import { StatusPill } from './common.js';
import { memberPill, memberStartup, recoveryNode } from './runtime-phase.js';
import { EFFORT_LABELS } from '../theme.js';
import { localizeOption } from '../config.js';
import { depthLabel } from '../swarm-shared.js';
import { shortCommit } from '../swarm-history.js';
import { memberSignals } from '../swarm-signals.js';
import type { SwarmMemberGate } from '../contracts.js';
import type { SwarmMemberCardProps } from '../swarm-pane-types.js';

/** Who this node can be paused/resumed by the operator: never the coordinator, never a ghost. */
function pausable(props: SwarmMemberCardProps): boolean {
  const member = props.member;
  if (member.role === 'coordinator') return false;
  return member.state !== 'killed' && member.state !== 'proposed' && member.state !== 'spawning';
}

/** "+ 子节点" exists only below the depth ceiling, and only for a member that can still act. */
function canSpawnChild(props: SwarmMemberCardProps): boolean {
  const member = props.member;
  return (
    Number(member.depth) < 2 && member.state !== 'killed' && member.state !== 'proposed'
  );
}

const GATE_LABELS: Record<string, string> = {
  review_request: '评审',
  result: '结果',
};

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
    selectedVersion,
    run,
    onInspect,
    onOpenBoard,
    onOpenDiff,
    onPause,
    onResume,
    onSelectVersion,
    onAddChild,
    onDiffMerge,
  } = props;
  const signals = memberSignals(member, detail, s);
  const versions = member.sessionHistory ?? [];
  const activeVersion = member.activeVersion ?? 1;
  const viewedVersion = versions.some((entry) => entry.version === selectedVersion)
    ? selectedVersion
    : activeVersion;
  const viewed = versions.find((entry) => entry.version === viewedVersion);
  const health = detail.worktreeHealth?.[member.name];
  // Gate evidence lives on the runtime detail, never on the persisted member record.
  const gate: SwarmMemberGate | null = props.gate ?? detail.gates?.[member.name] ?? null;
  const paused = member.state === 'stopped';
  // Green badge only when the last gate really passed *and* work is still waiting to be merged.
  const showGreenGate = Boolean(gate?.passed && gate.unmerged && member.worktreePath && member.sessionId);
  const recovering = coldResumeEnabled && recoveryNode(detail, member);
  const canControl = !recovering && pausable(props);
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
  if (paused) {
    lines.push([
      'paused',
      '已暂停：唤醒已屏蔽，点击「继续」按挂起游标续推未送达的消息',
    ]);
  }
  if (gate && !showGreenGate) {
    lines.push([
      'gate',
      gate.passed ? '门禁已通过（工作树暂无未合并改动）' : `门禁未通过：${gate.failedCommand || 'verify 命令失败'}`,
    ]);
  }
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
      'data-paused': String(paused),
      'data-gate': showGreenGate ? 'passed' : gate ? 'failed' : undefined,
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
          memberPill(s, detail, member),
          showGreenGate
            ? h(
                'span',
                {
                  className: 'am-gate-badge',
                  'data-role': 'gate',
                  title: `WorktreeGate 通过 · ${GATE_LABELS[gate?.kind ?? ''] || gate?.kind} · ${gate?.durationMs ?? 0}ms${gate?.changedFiles ? ` · ${gate.changedFiles} 个文件待合并` : ''}`,
                },
                '门禁通过',
              )
            : null,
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
        member.worktreePath
          ? h(
              'div',
              { className: 'am-row-hint', title: member.worktreePath },
              `Worktree 状态：${member.branch || '(detached)'} · ${member.worktreePath}`,
            )
          : null,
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
      canControl
        ? h(
            'button',
            {
              type: 'button',
              className: paused ? 'am-btn tiny primary' : 'am-btn tiny',
              'data-role': paused ? 'resume' : 'pause',
              disabled: Boolean(pending),
              title: paused
                ? '恢复为待命，并按挂起游标续推未送达的留言'
                : '取消该成员正在运行的 ACP 回合并暂停，暂停期间不再被唤醒',
              onClick: () =>
                paused ? onResume?.(member.name) : onPause?.(member.name),
            },
            paused ? '继续' : '暂停',
          )
        : null,
      canSpawnChild(props)
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny',
              'data-role': 'add-child',
              disabled: Boolean(pending),
              title: `以 @${member.name} 为上级新增一个子节点（depth ${Number(member.depth) + 1}）`,
              onClick: () => onAddChild?.(member.name),
            },
            '+ 子节点',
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
      recovering
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              'data-action': 'resume-cold-member',
              disabled: Boolean(pending || memberStartup(s, swarmId, member.name) || detail.memberPhases?.[member.name] === 'starting'),
              title:
                health && health.state !== 'ok'
                  ? health.message || '工作树异常，继续会被拒绝并给出诊断'
                  : '为该成员创建新 ACP 会话并衔接留言板游标',
              onClick: () => onResume?.(member.name),
            },
            '继续',
          )
        : null,
      showGreenGate
        ? h(
            'button',
            {
              type: 'button',
              className: 'am-btn tiny primary',
              'data-role': 'diff-merge',
              disabled: Boolean(pending),
              title: '查看工作树 Diff 并做一次保守的合并预检（dry-run，不真正合并）',
              onClick: () => onDiffMerge?.(member),
            },
            'Diff & 合并',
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
              title: '开启新上下文会话（保留工作树与改动，旧会话存档可回看）',
              onClick: () =>
                void run('切换新会话', async () => {
                  await s?.swarmAction(
                    swarmId,
                    `/members/${encodeURIComponent(member.name)}/rollover`,
                    {},
                  );
                  await s?.refreshSwarms();
                }),
            },
            '新会话',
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
                  await s?.swarmAction(
                    swarmId,
                    `/members/${encodeURIComponent(member.name)}/retire`,
                    {},
                  );
                  await s?.refreshSwarms();
                }),
            },
            '移除',
          )
        : null,
    ),
  );
}
