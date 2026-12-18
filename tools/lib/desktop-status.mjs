/**
 * `pnpm web` / `pnpm desktop` 的纯判定层：只把事实映射成结论，不碰文件系统、进程或控制台。
 * 宿主目标（dsh web 或桌面版）只决定停止/重启的文案，判定顺序两者完全相同。
 *
 * 背景（2026-12-13 的真实故障）：宿主 12:22 启动，15:30 给 skill-sync 新增了一个导出，
 * 22:08 构建完成后在插件页把 Agent Mesh 关闭再启用，报
 *   "does not provide an export named 'upsertCatalogSkills'"
 * 因为 Node 的 ESM 缓存属于进程：插件自身可以重新 import，已加载的依赖模块不会。
 * 旧脚本只比较「进程启动时间 vs 产物时间」，于是把这种情况也建议成「插件页关掉再打开」，
 * 让人误以为热重载失败是插件坏了。这里把三类事实拆开：
 *   安装态（profile 是否声明并解析） / 构建态（源码 vs 产物） / 运行态（进程 vs 各包产物）。
 * 判定直接决定下一步文案；测试锁住「依赖包更新不得再建议热重载」。
 */

import { resolveHostTarget } from './dsh-host.mjs';

export const PLUGIN_PACKAGE_NAME = 'dsh-plugin-agent-mesh';
// 2026-12-18 前的包名。npm 上的 @agent-mesh 作用域属于别人，发布不了，于是改成不带作用域的名字；
// 按旧名登记的 profile 会加载失败（cordis.patch.yml 与前端模块 id 都按新名找），要先 remove 旧名再 add。
export const LEGACY_PLUGIN_PACKAGE_NAME = '@agent-mesh/dsh-plugin-agent-mesh';
export const PLUGIN_PACKAGE_DIR = 'dsh-plugin-agent-mesh';

function packagesAhead(hostPackages, startedMs) {
  return hostPackages
    .filter((pkg) => pkg.builtMs !== null && pkg.builtMs > startedMs)
    .map((pkg) => pkg.name);
}

/**
 * @param {object} input
 * @param {{status: 'ok'|'missing'|'skipped', profileDir?: string|null, dependencyCount?: number, missing?: string[], bundleDeclared?: boolean, legacyName?: boolean, pluginDir?: string, detail?: string, linkMismatch?: {actual: string, expected: string}|null}} input.install
 * @param {{stale: string[], uiStale: boolean}} input.build
 * @param {{status: 'ok'|'failed'|'skipped', detail?: string}} input.load
 * @param {number|null} input.startedMs
 * @param {{name: string, builtMs: number|null}[]} input.hostPackages
 * @param {number|null} input.uiBuiltMs
 * @param {'web'|'desktop'} [input.target] 宿主目标，缺省 web（日常联调用 dsh web）
 * @param {{pid?: number, restartCommand?: string|null}|null} [input.host] 选中的宿主进程
 */
export function decideDesktopState(input) {
  const target = resolveHostTarget(input.target ?? 'web');
  const host = input.host ?? null;
  const recheck = 'pnpm ' + target.id + ' --check';
  const install = input.install;
  const build = input.build;
  const load = input.load;
  const startedMs = input.startedMs;
  const hostPackages = input.hostPackages;
  const uiBuiltMs = input.uiBuiltMs;
  const installNote =
    install.status === 'skipped' && install.detail ? ['安装态未核对：' + install.detail] : [];

  const finish = (verdict, ok, headline, reasons, steps) => ({
    verdict,
    ok,
    headline,
    reasons: reasons.concat(installNote),
    steps,
    ahead: { dependencies: [], plugin: false, ui: false },
  });

  if (install.status === 'missing' && install.legacyName) {
    const profile = /[\\/]profiles[\\/]([^\\/]+)[\\/]?$/.exec(install.profileDir ?? '')?.[1] ?? target.profile;
    return finish(
      'fix-install',
      false,
      'profile 还按改名前的包名登记 Agent Mesh：重新添加一次插件，否则重启后加载不到。',
      [
        'profile 的 dsh.profile.bundles 里是 ' + LEGACY_PLUGIN_PACKAGE_NAME + '；插件已改名为 ' + PLUGIN_PACKAGE_NAME + '。',
      ],
      [
        target.stop(host),
        'dsh plugin --profile ' + profile + ' remove ' + LEGACY_PLUGIN_PACKAGE_NAME,
        'dsh plugin --profile ' + profile + ' add "link:' + (install.pluginDir || '<packages/' + PLUGIN_PACKAGE_DIR + ' 的绝对路径>') + '"',
        target.start(host),
        '再运行 ' + recheck + '。',
      ],
    );
  }

  if (install.status === 'missing') {
    const reasons = [];
    if (install.missing && install.missing.length > 0) {
      reasons.push('这些声明依赖无法从 profile 解析：' + install.missing.join(', ') + '。');
    }
    if (install.bundleDeclared === false) {
      reasons.push('profile 的 dsh.profile.bundles 没有声明 ' + PLUGIN_PACKAGE_NAME + '。');
    }
    if (install.detail) reasons.push(install.detail);
    const steps = [
      target.stop(host),
      'pnpm dsh:profile-install --dir "' + (install.profileDir || '<' + target.profile + ' profile 的绝对路径>') + '" --apply',
      target.start(host),
      '再运行 pnpm ' + target.id + '，构建并重新核对。',
    ];
    return finish(
      'fix-install',
      false,
      'profile 里没有可用的 Agent Mesh 安装：先修安装，热重载或重启都不会加载未安装的插件。',
      reasons,
      steps,
    );
  }

  if (install.status === 'ok' && install.linkMismatch) {
    const reasons = [
      'profile 里的 ' + PLUGIN_PACKAGE_NAME + ' 指向 ' + install.linkMismatch.actual + '，不是当前工作树 ' + install.linkMismatch.expected + '。',
      '在当前工作树构建产物不会生效到该 profile（常见原因：当前在 Git Worktree，或 profile 用了副本而非 link:）。',
    ];
    const steps = [
      '若这是预期（在 Worktree 开发，' + target.label + ' 挂主仓库）：合并回主工作树后再在主工作树跑 pnpm ' + target.id + '。',
      '若要把该 profile 切到当前工作树：改用 link: 指向当前插件目录后执行 pnpm dsh:profile-install --dir "' +
        (install.profileDir || '<profile 绝对路径>') +
        '" --apply --force。',
    ];
    return finish(
      'link-mismatch',
      false,
      'profile 的插件挂载目标不是当前工作树：本次构建不会被该 ' + target.label + ' 实例加载。',
      reasons,
      steps,
    );
  }

  const stale = build.stale || [];
  if (stale.length > 0 || build.uiStale) {
    const reasons = [];
    if (stale.length > 0) reasons.push('源码比产物新：' + stale.join(', ') + '。');
    if (build.uiStale) reasons.push('ui/src 比 ui/client.js 新，客户端产物过期。');
    const steps = ['pnpm run build'];
    if (build.uiStale) steps.push('pnpm run build:ui');
    steps.push('再运行 ' + recheck + ' 核对。');
    return finish(
      'fix-build',
      false,
      '产物与源码不一致：当前产物不能作为重载依据，先构建。',
      reasons,
      steps,
    );
  }

  if (load.status === 'failed') {
    const reasons = ['从 profile 目录 fresh import 失败：' + (load.detail || '无详细错误')];
    const steps = [
      '先修构建或导出错误（pnpm run build），重启宿主不会让无法 import 的 dist 变好。',
      '修好后重新运行 ' + recheck + '。',
    ];
    return finish(
      'fix-load',
      false,
      '磁盘上的插件无法被新进程加载：这是构建/导出问题，不是旧进程缓存。',
      reasons,
      steps,
    );
  }

  if (startedMs === null) {
    const reasons = ['读不到 ' + target.label + ' 进程启动时间（可能未运行，或不是 Windows）。'];
    const steps = ['启动或重启 ' + target.label + ' 后运行 ' + recheck + '；或从任务管理器确认进程启动时间。'];
    return finish(
      'unknown',
      true,
      '无法判断运行态：不要假设当前进程已经加载了最新产物。',
      reasons,
      steps,
    );
  }

  const ahead = packagesAhead(hostPackages, startedMs);
  const dependencies = ahead.filter((name) => name !== PLUGIN_PACKAGE_DIR);
  const pluginAhead = ahead.indexOf(PLUGIN_PACKAGE_DIR) >= 0;
  const uiAhead = uiBuiltMs !== null && uiBuiltMs > startedMs;

  if (dependencies.length > 0) {
    const reasons = [
      '晚于进程启动的依赖包：' + dependencies.join(', ') + '。',
      'Node 的模块缓存属于进程：插件行可以重新 import，已加载的依赖模块不会；典型报错是 “does not provide an export named ...”。',
    ];
    const steps = [
      target.stop(host),
      target.start(host),
      '不要用插件页「关闭再启用」代替完全重启：它不能替换进程里已缓存的依赖模块。',
      '重启后运行 ' + recheck + ' 复验。',
    ];
    if (uiAhead) steps.splice(steps.length - 1, 0, '刷新页面加载新的客户端产物。');
    return {
      verdict: 'restart',
      ok: true,
      headline: '依赖包产物比进程新：必须完全重启，热重载必然加载不到新依赖代码。',
      reasons: reasons.concat(installNote),
      steps,
      ahead: { dependencies, plugin: pluginAhead, ui: uiAhead },
    };
  }

  if (pluginAhead) {
    const steps = ['在插件页把 Agent Mesh 关闭再启用（HMR），宿主代码会重新 import。'];
    if (uiAhead) steps.push('刷新页面加载新的客户端产物。');
    steps.push('仍无变化再运行 ' + recheck + '。');
    return {
      verdict: 'toggle',
      ok: true,
      headline: '只有插件包自身产物比进程新：可以热重载，无需重启。',
      reasons: ['依赖包都没有变化，热重载不会碰到 ESM 缓存问题。'].concat(installNote),
      steps,
      ahead: { dependencies, plugin: true, ui: uiAhead },
    };
  }

  if (uiAhead) {
    return {
      verdict: 'refresh',
      ok: true,
      headline: '宿主已是最新，只有前端产物更新：刷新页面即可。',
      reasons: ['宿主产物都不比进程新，client.js 比进程新。'].concat(installNote),
      steps: ['刷新页面。'],
      ahead: { dependencies, plugin: false, ui: true },
    };
  }

  return {
    verdict: 'ready',
    ok: true,
    headline: '进程启动晚于全部产物，当前进程已加载最新构建。',
    reasons: ['无需重载；界面仍旧就先刷新页面。'].concat(installNote),
    steps: [],
    ahead: { dependencies, plugin: false, ui: false },
  };
}
