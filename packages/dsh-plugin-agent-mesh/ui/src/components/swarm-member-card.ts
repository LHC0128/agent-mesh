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
import { memberScene } from '../portrait-state.js';
import type { SwarmMemberGate } from '../contracts.js';
import type { SwarmMemberCardProps } from '../swarm-pane-types.js';
import { tr } from '../i18n/index.js';
import { pathLabel, tagLabel } from '../host-ui.js';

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
  get review_request() { return tr('swarm.gateKindReview'); },
  get result() { return tr('swarm.gateKindResult'); },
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
  if (signals.doing) lines.push(['doing', tr('swarm.signalDoing', { doing: signals.doing })]);
  if (signals.plan) lines.push(['plan', tr('swarm.signalPlan', { plan: signals.plan })]);
  if (signals.blocked) lines.push(['blocked', signals.blocked]);
  if (signals.waitingFor) lines.push(['waiting', tr('swarm.signalWaitingFor', { member: signals.waitingFor })]);
  if (member.lastError) lines.push(['blocked', tr('swarm.signalError', { error: member.lastError })]);
  if (health && health.state !== 'ok') {
    lines.push([
      'worktree',
      tr('swarm.worktreeHealthShort', {
        problem: health.state === 'missing' ? tr('swarm.worktreeMissing') : tr('swarm.worktreeInvalid'),
        detail: health.message || tr('swarm.worktreeNoDiagnosis'),
      }),
    ]);
  }
  if (member.state === 'proposed') {
    lines.push(['plan', tr('swarm.proposalLine', { brief: member.brief || member.scopeSummary || tr('swarm.pendingReview') })]);
  }
  if (paused) {
    lines.push([
      'paused',
      tr('swarm.pausedLine'),
    ]);
  }
  if (gate && !showGreenGate) {
    lines.push([
      'gate',
      gate.passed
        ? tr('swarm.gatePassedClean')
        : tr('swarm.gateFailed', { command: gate.failedCommand || tr('swarm.gateVerifyFailed') }),
    ]);
  }
  if (viewed && viewed.version !== activeVersion) {
    lines.push([
      'history',
      tr('swarm.readOnlyReplay', { version: viewed.version, commit: shortCommit(viewed.worktreeCommit) }),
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
      h(AgentFace, { adapterId: member.adapterId, scene: memberScene(s, detail, member), size: 48 }),
      h(
        'div',
        { className: 'am-row-text' },
        h(
          'div',
          { className: 'am-row-title', style: { flexWrap: 'wrap' } },
          `@${member.name}`,
          tagLabel(depthLabel(member.depth)),
          h(StatusPill, { status: member.state }),
          memberPill(s, detail, member),
          showGreenGate
            ? h(
                'span',
                {
                  className: 'am-gate-badge',
                  'data-role': 'gate',
                  title: tr('swarm.gateBadgeTitle', {
                    kind: GATE_LABELS[gate?.kind ?? ''] || gate?.kind,
                    ms: gate?.durationMs ?? 0,
                    pending: gate?.changedFiles ? tr('swarm.gatePendingFiles', { count: gate.changedFiles }) : '',
                  }),
                },
                tr('swarm.gatePassedBadge'),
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
              ? tr('swarm.effortChip', { effort: localizeOption(EFFORT_LABELS, member.reasoningEffort, member.reasoningEffort) })
              : null,
            member.spawnedBy ? tr('swarm.dispatchedBy', { member: member.spawnedBy }) : null,
            member.branch ? tr('swarm.worktreeChip', { branch: member.branch }) : null,
          ]
            .filter(Boolean)
            .join(' · '),
        ),
        member.worktreePath
          ? h(
              'div',
              { className: 'am-row-hint am-row-path' },
              tr('swarm.worktreeStatusTitle', { branch: member.branch || '(detached)' }),
              pathLabel(member.worktreePath),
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
              title: tr('swarm.versionSwitchTitleShort'),
              value: String(viewedVersion),
              onChange: (e) => onSelectVersion(member.name, Number(e.target.value)),
            },
            ...versions.map((entry) =>
              h(
                'option',
                { key: entry.version, value: String(entry.version) },
                `v${entry.version}${entry.version === activeVersion ? tr('swarm.versionCurrentSuffix') : tr('swarm.versionReadOnlySuffix')}`,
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
                ? tr('swarm.resumeTitle')
                : tr('swarm.pauseTitle'),
              onClick: () =>
                paused ? onResume?.(member.name) : onPause?.(member.name),
            },
            paused ? tr('swarm.continue') : tr('swarm.pause'),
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
              title: tr('swarm.addChildTitle', { member: member.name, depth: Number(member.depth) + 1 }),
              onClick: () => onAddChild?.(member.name),
            },
            tr('swarm.addChild'),
          )
        : null,
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          onClick: () => onInspect(member.name, 'activity'),
        },
        tr('swarm.liveActivity'),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'am-btn tiny',
          onClick: () => onOpenBoard(member.name),
        },
        tr('swarm.board'),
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
                  ? health.message || tr('swarm.worktreeBrokenContinueTitle')
                  : tr('swarm.continueTitle'),
              onClick: () => onResume?.(member.name),
            },
            tr('swarm.continue'),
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
              title: tr('swarm.diffMergeTitle'),
              onClick: () => onDiffMerge?.(member),
            },
            tr('swarm.diffMerge'),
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
              title: tr('swarm.rolloverTitle'),
              onClick: () =>
                void run(tr('swarm.rolloverSession'), async () => {
                  await s?.swarmAction(
                    swarmId,
                    `/members/${encodeURIComponent(member.name)}/rollover`,
                    {},
                  );
                  await s?.refreshSwarms();
                }),
            },
            tr('swarm.newSession'),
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
              title: tr('swarm.stopMemberTitle'),
              onClick: () =>
                void run(tr('swarm.removeMember'), async () => {
                  await s?.swarmAction(
                    swarmId,
                    `/members/${encodeURIComponent(member.name)}/retire`,
                    {},
                  );
                  await s?.refreshSwarms();
                }),
            },
            tr('swarm.remove'),
          )
        : null,
    ),
  );
}
