// B7: real end-to-end swarm acceptance with the three installed CLIs and real
// model inference. Runs in a throwaway git repo; never touches the user's
// repository, `~/.dsh` profiles or the plugin config file.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { AgentMeshService, SwarmService } from '../packages/dsh-plugin-agent-mesh/dist/index.js';
import { createTempRepo, report, round, tempDir } from './lib.mjs';

const HARD_TIMEOUT_MS = Number(process.env.B7_TIMEOUT_MS ?? 480_000);
const COORDINATOR = process.env.B7_COORDINATOR ?? 'antigravity';
const WORKERS = (process.env.B7_WORKERS ?? 'qoder,dsh').split(',').map((entry) => entry.trim()).filter(Boolean);

const GOAL = [
  '在这个仓库里并行完成两件互不依赖的小事：',
  '1) 新增 src/format.js，导出 formatDate(date)，返回 YYYY-MM-DD 字符串；',
  '2) 新增 src/parse.js，导出 parseDate(text)，把 YYYY-MM-DD 解析成 Date。',
  `请用 swarm_spawn 分别拉起两个 worker：第一个的适配器用 ${WORKERS[0] ?? 'qoder'}，第二个用 ${WORKERS[1] ?? 'dsh'}，各自在独立 worktree 里用原生工具写文件并提交。`,
  '等两个 worker 都在板上发了 result 之后，你在板上发一条 result 总结就结束，不要再拉新成员。',
].join('\n');

const { repo, root } = await createTempRepo();
const swarmDir = await tempDir('agent-mesh-bench-real-');

const service = new AgentMeshService({ configFile: null });
const swarm = new SwarmService(service, { swarmDir });
service.addSessionMcpProvider(swarm);

const timeline = [];
const mark = (label, extra = {}) => {
  timeline.push({ at: Date.now(), label, ...extra });
};
service.subscribe((event) => {
  if (event.type === 'session_spawned' || event.type === 'session_closed') mark(event.type, { sessionId: event.sessionId });
});
swarm.subscribe((event) => {
  if (event.type === 'swarm_member_state') mark('member_state', { member: event.member?.name, state: event.member?.state });
  if (event.type === 'swarm_turn') mark('turn', { member: event.memberName, outcome: event.outcome });
  if (event.type === 'swarm_warning') mark('warning', { message: event.message });
});

const result = { coordinator: COORDINATOR, workers: WORKERS, goal: GOAL };
let swarmId = null;

try {
  const t0 = Date.now();
  const coordinator = await service.spawnSession({
    adapterId: COORDINATOR,
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  result.spawnCoordinatorMs = round(Date.now() - t0);
  mark('coordinator_spawned', { sessionId: coordinator.session.id });

  const startedAt = Date.now();
  const started = await swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: GOAL,
    title: 'bench real swarm',
    allowedAdapters: [COORDINATOR, ...WORKERS],
  });
  swarmId = started.swarm.id;
  result.swarmStartMs = round(Date.now() - startedAt);
  mark('swarm_started');

  let idleError = null;
  try {
    await swarm.idle(swarmId, { timeoutMs: HARD_TIMEOUT_MS });
  } catch (error) {
    idleError = error instanceof Error ? error.message : String(error);
  }
  result.idleError = idleError;
  result.wallClockMs = round(Date.now() - startedAt);

  const detail = swarm.detail(swarmId);
  result.members = detail.members.map((member) => ({
    name: member.name,
    adapterId: member.adapterId,
    state: member.state,
    workspaceMode: member.workspaceMode,
    worktreePath: member.worktreePath,
    branch: member.branch,
    lastTurnHadExternalEvidence: member.lastTurnHadExternalEvidence,
    lastError: member.lastError,
  }));
  result.boardHeadSeq = detail.swarm.boardHeadSeq;
  result.board = detail.board.slice(-12).map((message) => ({
    seq: message.seq,
    sender: message.sender,
    kind: message.kind,
    mentions: message.mentions,
    bodyHead: message.body.slice(0, 160),
  }));
  result.budget = detail.budget;
  result.poolStats = service.warmPoolStats();
  result.turns = timeline.filter((entry) => entry.label === 'turn').length;
  result.warnings = timeline.filter((entry) => entry.label === 'warning').map((entry) => entry.message);

  const worktrees = await fs.readdir(path.join(root, '.agent-mesh-worktrees')).catch(() => []);
  result.worktrees = worktrees;
  const files = [];
  for (const dir of worktrees) {
    const entries = await fs.readdir(path.join(root, '.agent-mesh-worktrees', dir, 'src')).catch(() => []);
    files.push({ worktree: dir, src: entries });
  }
  result.worktreeFiles = files;

  const shutdownAt = Date.now();
  await swarm.shutdown(swarmId);
  result.shutdownMs = round(Date.now() - shutdownAt);
  result.poolStatsAfterShutdown = service.warmPoolStats();
} catch (error) {
  result.fatal = error instanceof Error ? error.message : String(error);
} finally {
  await service.dispose().catch(() => {});
  await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
}

result.timeline = timeline.slice(0, 80);
report('b7-real-swarm', result);
