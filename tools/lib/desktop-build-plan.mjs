/**
 * `pnpm desktop` 的纯增量构建规划器：只根据包依赖图与时间戳决定「哪些包真正需要编译」，
 * 不碰文件系统或子进程，便于单测锁住边界。
 *
 * 为什么必须增量：
 * 1. 全量 `pnpm -r build` 每次都要重编 7 个包（~3.7s），即使只改了 1 行前端代码。
 * 2. 更致命的是全量重编会把所有未改动依赖包的 `dist/` mtime 全部推进到当前时刻，
 *    导致运行态判定误报「依赖包超前，必须完全重启 DeepSeek Harness」，
 *    把原本 0.2s 刷新页面（refresh）或 1s 热重载（toggle）拖成 30-60s 完全重启。
 */

/**
 * @typedef {{
 *   name: string,
 *   internalDeps: string[],
 *   sourceMs: number | null,
 *   distMs: number | null,
 *   entryExists: boolean,
 * }} PackageBuildSnapshot
 */

/**
 * @typedef {{
 *   packages: PackageBuildSnapshot[],
 *   uiSourceMs: number | null,
 *   uiBuiltMs: number | null,
 *   hostOnly?: boolean,
 *   uiOnly?: boolean,
 *   force?: boolean,
 * }} BuildPlanInput
 */

/**
 * 计算最小增量构建计划：
 * - 直接过期：缺少 dist/index.js、distMs 为空、或 sourceMs > distMs（或 force=true）
 * - 依赖传递过期：依赖包在本次待构建集合里，或依赖包现有 distMs > 当前包 distMs
 * - 按拓扑波次分组（waves），同波次内无依赖冲突，可并行执行 tsc。
 *
 * @param {BuildPlanInput} input
 */
export function planDesktopBuild(input) {
  const packages = input.packages || [];
  const hostOnly = input.hostOnly === true;
  const uiOnly = input.uiOnly === true;
  const force = input.force === true;

  const byName = new Map();
  for (const pkg of packages) {
    byName.set(pkg.name, pkg);
  }

  /** @type {Map<string, string[]>} */
  const reasons = new Map();
  const addReason = (name, reason) => {
    const list = reasons.get(name) || [];
    if (!list.includes(reason)) list.push(reason);
    reasons.set(name, list);
  };

  if (!uiOnly) {
    for (const pkg of packages) {
      if (force) {
        addReason(pkg.name, 'force');
        continue;
      }
      if (!pkg.entryExists || pkg.distMs === null) {
        addReason(pkg.name, 'missing-dist');
        continue;
      }
      if (pkg.sourceMs !== null && pkg.sourceMs > pkg.distMs) {
        addReason(pkg.name, 'source-newer');
      }
    }

    // 沿依赖边向依赖方传递：依赖包本次要重编，或依赖包产物已比本包新，本包必须重编。
    let changed = true;
    while (changed) {
      changed = false;
      for (const pkg of packages) {
        for (const depName of pkg.internalDeps || []) {
          const dep = byName.get(depName);
          if (!dep) continue;
          const depWillBuild = reasons.has(depName);
          const depDistNewer =
            dep.distMs !== null && pkg.distMs !== null && dep.distMs > pkg.distMs;
          if ((depWillBuild || depDistNewer) && !reasons.has(pkg.name)) {
            addReason(pkg.name, depWillBuild ? 'dep:' + depName : 'dep-dist-newer:' + depName);
            changed = true;
          }
        }
      }
    }
  }

  // 对待构建子集做 Kahn 拓扑分层，确保依赖先于依赖方编译，且同层可并行。
  const toBuild = new Set(reasons.keys());
  /** @type {string[][]} */
  const waves = [];
  const remaining = new Set(toBuild);

  while (remaining.size > 0) {
    const wave = [];
    for (const name of remaining) {
      const pkg = byName.get(name);
      const pendingDeps = (pkg?.internalDeps || []).filter((dep) => remaining.has(dep));
      if (pendingDeps.length === 0) {
        wave.push(name);
      }
    }
    if (wave.length === 0) {
      throw new Error(
        'Detected cyclic workspace dependency among stale packages: ' + [...remaining].sort().join(', '),
      );
    }
    wave.sort();
    waves.push(wave);
    for (const name of wave) remaining.delete(name);
  }

  const uiStale =
    input.uiBuiltMs === null ||
    (input.uiSourceMs !== null && input.uiSourceMs > input.uiBuiltMs);
  const buildUi = !hostOnly && (force || uiStale);

  const hostPackages = waves.flat();
  const skippedHostPackages = packages
    .map((pkg) => pkg.name)
    .filter((name) => !toBuild.has(name))
    .sort();

  return {
    waves,
    hostPackages,
    skippedHostPackages,
    buildUi,
    uiReason: !buildUi
      ? null
      : force
        ? 'force'
        : input.uiBuiltMs === null
          ? 'missing-client'
          : 'ui-source-newer',
    reasons: Object.fromEntries(reasons.entries()),
  };
}
