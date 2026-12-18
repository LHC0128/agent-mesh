import { isRecord } from '@agent-mesh/wire';
import { opencodeAdapter } from './agents/opencode.js';
import { discoverAdapter } from './discover.js';
import { createDiscoveryContext } from './helpers.js';
import { runReadOnlyCli, unavailableSnapshot } from './quota-cli.js';
import {
  clampPercent,
  looksUnauthenticated,
  normalizeIsoTimestamp,
  parseLooseJson,
  sanitizeCliMessage,
} from './quota-parse-utils.js';
import type { AdapterQuotaBucket, AdapterQuotaFetchOptions, AdapterQuotaSnapshot } from './quota-types.js';

const OPENCODE_GO_METERS = [
  { key: 'rolling', id: 'opencode-go-5h', label: '5 小时窗口', window: '5h' },
  { key: 'weekly', id: 'opencode-go-weekly', label: '周窗口', window: 'weekly' },
  { key: 'monthly', id: 'opencode-go-monthly', label: '月窗口', window: 'monthly' },
] as const;

/**
 * Parses `opencode api experimental.usage.limits` (OpenCode's own read-only server route) into a
 * normalized snapshot. Meter `percent` is the share already used. Workspace id/name/usageURL and
 * Console budgets are dropped: the card shows only the OpenCode Go allowance.
 */
export function parseOpencodeUsageLimitsJson(
  stdout: string,
  options: {
    fetchedAt?: string;
    durationMs?: number;
    stderr?: string;
    exitCode?: number | null;
  } = {},
): AdapterQuotaSnapshot {
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  const source = 'opencode api experimental.usage.limits';
  const durationMeta =
    typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
      ? { durationMs: options.durationMs }
      : {};
  const base = { adapterId: 'opencode', support: 'full' as const, source, fetchedAt, ...durationMeta };

  const parsed = parseLooseJson(stdout);
  if (isRecord(parsed) && 'data' in parsed) {
    const data = parsed.data;
    if (data === null) {
      return {
        ...base,
        status: 'unauthenticated',
        note: 'OpenCode 尚未登录 OpenCode Console 工作区，请先运行 opencode auth login。',
        groups: [],
      };
    }
    const go = isRecord(data) && isRecord(data.go) ? data.go : undefined;
    if (!go) {
      return {
        ...base,
        status: 'account_only',
        note: '当前 OpenCode Console 工作区未返回 OpenCode Go 订阅额度。',
        groups: [],
      };
    }
    const buckets: AdapterQuotaBucket[] = [];
    let limited = false;
    for (const meter of OPENCODE_GO_METERS) {
      const raw = go[meter.key];
      if (!isRecord(raw) || typeof raw.percent !== 'number' || !Number.isFinite(raw.percent)) continue;
      const usedPercent = clampPercent(raw.percent);
      const remainingPercent = 100 - usedPercent;
      if (raw.limited === true || remainingPercent <= 0) limited = true;
      const resetAt = normalizeIsoTimestamp(raw.resetsAt);
      buckets.push({
        id: meter.id,
        label: meter.label,
        window: meter.window,
        remainingPercent,
        usedPercent,
        ...(resetAt ? { resetAt } : {}),
      });
    }
    if (buckets.length === 0) {
      return {
        ...base,
        status: 'error',
        plan: 'OpenCode Go',
        note: 'OpenCode Go 额度响应缺少可识别的窗口数据。',
        groups: [],
      };
    }
    return {
      ...base,
      status: limited ? 'limited' : 'ok',
      plan: 'OpenCode Go',
      groups: [{ id: 'opencode-go', name: 'OpenCode Go', buckets }],
    };
  }

  const combined = `${stdout}\n${options.stderr ?? ''}`;
  if (looksUnauthenticated(combined)) {
    return {
      ...base,
      status: 'unauthenticated',
      note: 'OpenCode 尚未登录 OpenCode Console 工作区，请先运行 opencode auth login。',
      groups: [],
    };
  }
  const exitHint =
    typeof options.exitCode === 'number' && options.exitCode !== 0
      ? `opencode api 返回退出码 ${options.exitCode}`
      : '未能解析 opencode api 输出';
  return {
    ...base,
    status: 'error',
    note: sanitizeCliMessage(options.stderr || stdout, exitHint),
    groups: [],
  };
}

/**
 * OpenCode Go allowance through OpenCode's own read-only server route, called by the official
 * CLI (`opencode api experimental.usage.limits`): no credential is read or sent by Agent Mesh.
 */
export async function fetchOpencodeQuota(
  options: AdapterQuotaFetchOptions & {
    cwd: string;
    timeoutMs: number;
    fetchedAt: string;
    startedAt: number;
  },
): Promise<AdapterQuotaSnapshot> {
  const { cwd, timeoutMs, fetchedAt, startedAt } = options;
  const source = 'opencode api experimental.usage.limits';
  const command =
    options.commandOverride?.trim() ||
    discoverAdapter(opencodeAdapter, createDiscoveryContext(options.contextOverrides)).spec?.command;
  if (!command) {
    return unavailableSnapshot('opencode', 'full', '未在本机找到 opencode 可执行文件。', fetchedAt);
  }
  const res = await runReadOnlyCli(
    {
      id: 'opencode-quota',
      title: 'OpenCode CLI (usage limits)',
      tier: 'native-acp',
      command,
      args: ['api', 'experimental.usage.limits'],
    },
    { cwd, timeoutMs, onDiagnostic: options.onDiagnostic },
  );
  const durationMs = Date.now() - startedAt;
  if (res.timedOut || res.spawnError) {
    return {
      adapterId: 'opencode',
      support: 'full',
      status: 'error',
      source,
      note: res.timedOut ? 'opencode api 额度查询超时。' : res.spawnError,
      groups: [],
      fetchedAt,
      durationMs,
    };
  }
  return parseOpencodeUsageLimitsJson(res.stdout, {
    fetchedAt,
    durationMs,
    stderr: res.stderr,
    exitCode: res.exitCode,
  });
}
