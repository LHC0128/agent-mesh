import type { MeshSessionView, SwarmDetailView, SwarmMemberRecord } from '../contracts.js';
import type { MeshStore } from '../ui-types.js';
import { h } from '../runtime.js';
import { StatusPill } from './common.js';
import { tr } from '../i18n/index.js';

type Phase = NonNullable<SwarmDetailView['memberPhases']>[string];
const labels: Record<Phase, string> = {
  get ready() { return tr('chat.phaseReady'); },
  get running() { return tr('chat.phaseRunning'); },
  get awaiting_approval() { return tr('chat.phaseAwaitingApproval'); },
  get initializing() { return tr('chat.phaseInitializing'); },
  get closed() { return tr('chat.phaseClosed'); },
  get error() { return tr('chat.phaseError'); },
  get missing() { return tr('chat.phaseMissing'); },
  get unbound() { return tr('chat.phaseUnbound'); },
  get parked() { return tr('chat.phaseParked'); },
  get starting() { return tr('common.statusSpawning'); },
};

export function sessionPill(view: MeshSessionView | null | undefined, fallback?: Phase) {
  const status = view?.session.status;
  const phase = status === 'closed' || status === 'error' ? status : view?.phase ?? fallback;
  if (!phase || !labels[phase]) return status ? h(StatusPill, { status }) : null;
  const tone = phase === 'missing' ? 'err' :
    phase === 'awaiting_approval' || phase === 'initializing' || phase === 'starting' ? 'warn' : undefined;
  return h(StatusPill, { status: phase, tone, label: labels[phase],
    title: phase === 'parked' ? tr('chat.phaseParkedTitle') : tr('chat.phaseTitle', { label: labels[phase] }) });
}

export function recoveryNode(detail: SwarmDetailView | null | undefined, member: SwarmMemberRecord): boolean {
  const phase = detail?.memberPhases?.[member.name];
  return Boolean(detail?.coldResume && !member.sessionId && member.state === 'waiting' &&
    (phase === 'parked' || phase === 'starting' || (!phase && !member.brief)));
}

/** Mounted, but no member has a session: nothing runs until the user sends a message. */
export function swarmAsleep(detail: SwarmDetailView): boolean {
  return Boolean(detail.coldResume && !detail.coordinatorSessionId && !detail.members.some((member) => member.sessionId));
}

/** The member woke up without its earlier conversation, so it started over in an empty context. */
export function lostContext(member: SwarmMemberRecord): boolean {
  return Boolean(member.sessionId) &&
    member.sessionHistory?.find((entry) => entry.version === member.activeVersion)?.reason === 'cold_restart';
}

export function memberStartup(s: MeshStore | null | undefined, swarmId: string | undefined, name: string) {
  if (!swarmId) return undefined;
  const matches = (job: NonNullable<MeshStore['startup']>['running'][number]) =>
    job.swarmId === swarmId && job.memberName === name;
  return s?.startup?.waiting?.find(matches) ?? s?.startup?.running?.find(matches);
}

export function memberPill(s: MeshStore | null | undefined, detail: SwarmDetailView | null | undefined, member: SwarmMemberRecord) {
  if (member.state === 'proposed' || member.state === 'killed') return null;
  const view = member.sessionId ? s?.sessions?.find((v) => v.session.id === member.sessionId) : undefined;
  const job = memberStartup(s, detail?.swarm.id, member.name);
  if (job && 'blockedBy' in job) return h(StatusPill, { status: 'queued', label: job.blockedBy === 'adapter_limit'
    ? tr('chat.queuedAdapterFull') : tr('chat.queuedGlobalFull') });
  const fallback = job ? 'starting' : detail?.memberPhases?.[member.name];
  if (fallback === 'starting' && member.state === 'spawning') return null;
  return sessionPill(view, member.sessionId && fallback === 'parked' ? undefined : fallback);
}
