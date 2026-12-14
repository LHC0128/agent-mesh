import type { MeshSessionView, SwarmDetailView, SwarmMemberRecord } from '../contracts.js';
import type { MeshStore } from '../ui-types.js';
import { h } from '../runtime.js';
import { StatusPill } from './common.js';

type Phase = NonNullable<SwarmDetailView['memberPhases']>[string];
const labels: Record<Phase, string> = {
  ready: '会话就绪', running: '执行中', awaiting_approval: '等待审批', initializing: '初始化中',
  closed: '会话已关闭', error: '会话异常', missing: '会话失联', unbound: '未绑定会话',
  parked: '等待恢复', starting: '启动中',
};

export function sessionPill(view: MeshSessionView | null | undefined, fallback?: Phase) {
  const status = view?.session.status;
  const phase = status === 'closed' || status === 'error' ? status : view?.phase ?? fallback;
  if (!phase || !labels[phase]) return status ? h(StatusPill, { status }) : null;
  const tone = phase === 'missing' ? 'err' :
    phase === 'awaiting_approval' || phase === 'initializing' || phase === 'starting' ? 'warn' : undefined;
  return h(StatusPill, { status: phase, tone, label: labels[phase], title: `会话状态：${labels[phase]}` });
}

export function recoveryNode(detail: SwarmDetailView | null | undefined, member: SwarmMemberRecord): boolean {
  const phase = detail?.memberPhases?.[member.name];
  return Boolean(detail?.coldResume && !member.sessionId && member.state === 'waiting' &&
    (phase === 'parked' || phase === 'starting' || (!phase && !member.brief)));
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
    ? '排队 · 同类启动已满' : '排队 · 全局启动已满' });
  const fallback = job ? 'starting' : detail?.memberPhases?.[member.name];
  if (fallback === 'starting' && member.state === 'spawning') return null;
  return sessionPill(view, member.sessionId && fallback === 'parked' ? undefined : fallback);
}
