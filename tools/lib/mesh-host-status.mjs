/**
 * 独立 Mesh Host（`agent-mesh-host`）的运行态判定：纯函数，只吃事实。
 *
 * 2026-12-18 的真实故障：独立 Host 10:05 启动后一直持有 Agent Mesh 状态，dsh web 里的插件
 * 只是它的客户端；新加的适配器重启 dsh web 后仍不出现，而 `pnpm web --check` 只看 dsh web
 * 进程，报「已加载最新构建」。Host 自己的 build.status 早已是 stale。这里补上这一路。
 *
 * 事实来自状态目录里的 owner.lock（见 packages/dsh-plugin-agent-mesh/src/owner-lock.ts）：
 * kind=daemon 表示独立 Host 持有状态；startedAt 晚于它 import 全部模块的时刻，可作代码新旧的上界。
 * 只读：不读、不打印 apiToken，不连 Host 的 API，不发信号给进程。
 */

/** 与 owner-lock.ts 的 OWNER_STALE_MS 一致：心跳超过这个时长的记录视为已死。 */
export const OWNER_STALE_MS = 120_000;

/**
 * @param {object} input
 * @param {{kind?: unknown, pid?: unknown, startedAt?: unknown, heartbeatAt?: unknown}|null} input.lock owner.lock 解析结果，没有文件为 null
 * @param {number} input.nowMs
 * @param {{name: string, builtMs: number|null}[]} input.hostPackages 宿主包及其 dist 最新 mtime
 */
export function decideMeshHostState(input) {
  const lock = input.lock;
  if (!lock || typeof lock !== 'object') {
    return { status: 'none', line: '无独立 Host（状态由 DSH 内嵌插件持有）', ahead: [], reasons: [], steps: [] };
  }
  if (lock.kind !== 'daemon') {
    return { status: 'embedded', line: '无独立 Host（状态由 DSH 内嵌插件持有）', ahead: [], reasons: [], steps: [] };
  }
  const pid = typeof lock.pid === 'number' ? lock.pid : null;
  const startedMs = typeof lock.startedAt === 'string' ? Date.parse(lock.startedAt) : NaN;
  const heartbeatMs = typeof lock.heartbeatAt === 'string' ? Date.parse(lock.heartbeatAt) : NaN;
  if (!Number.isFinite(heartbeatMs) || input.nowMs - heartbeatMs > OWNER_STALE_MS) {
    return {
      status: 'dead',
      line: '独立 Host 锁已过期（PID ' + (pid ?? '?') + ' 心跳停止），下一个实例会接管',
      ahead: [],
      reasons: [],
      steps: [],
    };
  }
  const pidText = 'PID ' + (pid ?? '?');
  if (!Number.isFinite(startedMs)) {
    return {
      status: 'unknown',
      line: '独立 Host 运行中（' + pidText + '），启动时间不可读',
      ahead: [],
      reasons: ['owner.lock 缺少可解析的 startedAt，无法判断 Host 代码新旧。'],
      steps: ['运行 pnpm mesh-host status 确认 Host 状态。'],
    };
  }
  const ahead = input.hostPackages
    .filter((pkg) => pkg.builtMs !== null && pkg.builtMs > startedMs)
    .map((pkg) => pkg.name);
  if (ahead.length === 0) {
    return { status: 'current', startedMs, line: '独立 Host 运行中（' + pidText + '），已加载最新构建', ahead, reasons: [], steps: [] };
  }
  return {
    status: 'stale',
    startedMs,
    line: '独立 Host 运行中（' + pidText + '），代码比产物旧',
    ahead,
    reasons: [
      'Agent Mesh 状态由独立 Host 持有，DSH 里的插件只是它的客户端：面板和 API 都走 Host 进程里的旧代码，重启 DSH 不会换掉它。',
      '晚于 Host 启动的包：' + ahead.join(', ') + '。',
    ],
    steps: [
      '停止独立 Host：pnpm mesh-host stop（会结束它管理的会话与预热进程，先确认没有在跑的 Swarm）。',
      '重新启动：pnpm mesh-host start（原来带 --log 的话保留同样的参数）。',
      '刷新面板后运行 pnpm web --check 复验。',
    ],
  };
}
