import type {
  AdapterQuotaBucket,
  AdapterQuotaCredits,
  AdapterQuotaGroup,
  AdapterQuotaSnapshot,
} from './quota-types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 100) return 100;
  return Math.round(value);
}

function capitalizeWord(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed[0]!.toUpperCase() + trimmed.slice(1);
}

function normalizeIsoTimestamp(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const ms = value > 1e12 ? value : value * 1000;
    return new Date(ms).toISOString();
  }
  return undefined;
}

function parseLooseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

function formatAntigravityBucketLabel(windowCode: string | undefined, rawName: string | undefined): string {
  if (windowCode === '5h') return '5 小时窗口';
  if (windowCode === 'weekly') return '周窗口';
  if (rawName) {
    if (/five hour/i.test(rawName)) return '5 小时窗口';
    if (/weekly/i.test(rawName)) return '周窗口';
    return rawName.replace(/\s*Remaining$/i, '').trim() || rawName;
  }
  return windowCode ? `${windowCode} 窗口` : '配额窗口';
}

function formatCodexWindowMeta(
  mins: unknown,
  fallbackKey: 'primary' | 'secondary',
): { window: string; label: string } {
  if (typeof mins === 'number' && Number.isFinite(mins) && mins > 0) {
    if (mins === 300) return { window: '5h', label: '5 小时窗口' };
    if (mins === 10080) return { window: 'weekly', label: '周窗口' };
    if (mins >= 60 && mins % 60 === 0) {
      const hours = mins / 60;
      return { window: `${hours}h`, label: `${hours} 小时窗口` };
    }
    return { window: `${mins}m`, label: `${mins} 分钟窗口` };
  }
  return fallbackKey === 'primary'
    ? { window: 'primary', label: '主窗口' }
    : { window: 'secondary', label: '次窗口' };
}

function formatCodexPlan(planType: unknown, accountType: unknown): string | undefined {
  const raw = optString(planType)?.toLowerCase();
  switch (raw) {
    case 'plus':
      return 'ChatGPT Plus';
    case 'pro':
      return 'ChatGPT Pro';
    case 'team':
      return 'ChatGPT Team';
    case 'enterprise':
      return 'ChatGPT Enterprise';
    case 'free':
      return 'ChatGPT Free';
    case 'go':
      return 'ChatGPT Go';
    case 'edu':
      return 'ChatGPT Edu';
    default:
      break;
  }
  if (raw) return `ChatGPT ${capitalizeWord(raw)}`;
  if (optString(accountType)?.toLowerCase() === 'apikey') {
    return 'OpenAI API Key';
  }
  return undefined;
}

function formatQoderPlan(userType: unknown, accountType: unknown): string | undefined {
  const raw = optString(userType)?.toLowerCase();
  switch (raw) {
    case 'teams':
      return 'Qoder Teams';
    case 'team':
      return 'Qoder Team';
    case 'pro':
      return 'Qoder Pro';
    case 'plus':
      return 'Qoder Plus';
    case 'free':
      return 'Qoder Free';
    case 'enterprise':
      return 'Qoder Enterprise';
    default:
      break;
  }
  if (raw) return `Qoder ${capitalizeWord(raw)}`;
  const acct = optString(accountType);
  return acct ? `Qoder ${capitalizeWord(acct)}` : undefined;
}

function formatClaudePlan(subscriptionType: unknown, authMethod: unknown): string | undefined {
  const raw = optString(subscriptionType)?.toLowerCase();
  switch (raw) {
    case 'max':
      return 'Claude Max';
    case 'pro':
      return 'Claude Pro';
    case 'team':
      return 'Claude Team';
    case 'enterprise':
      return 'Claude Enterprise';
    case 'free':
      return 'Claude Free';
    default:
      break;
  }
  if (raw) {
    return raw.startsWith('claude') ? capitalizeWord(raw) : `Claude ${capitalizeWord(raw)}`;
  }
  const method = optString(authMethod);
  if (!method || method.toLowerCase() === 'none') return undefined;
  if (method.toLowerCase() === 'apikey') return 'Anthropic API Key';
  return method;
}

function looksUnauthenticated(text: string): boolean {
  return /unauthenticated|not logged in|not authenticated|please login|sign in|login required|credentials?\s+not\s+found|unauthorized/i.test(
    text,
  );
}

function sanitizeCliMessage(text: string | undefined, fallback: string): string {
  const line = (text ?? '')
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find(Boolean);
  if (!line) return fallback;
  return line.length > 200 ? `${line.slice(0, 197)}...` : line;
}

export function createUnsupportedQuotaSnapshot(
  adapterId: string,
  note: string,
  fetchedAt = new Date().toISOString(),
): AdapterQuotaSnapshot {
  return {
    adapterId,
    support: 'unsupported',
    status: 'unsupported',
    note,
    groups: [],
    fetchedAt,
  };
}

/** Parses `agy usage --json` output into a normalized quota snapshot (no PII). */
export function parseAntigravityUsageJson(
  stdout: string,
  options: {
    plan?: string;
    fetchedAt?: string;
    durationMs?: number;
    stderr?: string;
    exitCode?: number | null;
  } = {},
): AdapterQuotaSnapshot {
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  const plan = optString(options.plan);
  const source = 'agy usage --json';
  const durationMeta =
    typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
      ? { durationMs: options.durationMs }
      : {};

  const parsed = parseLooseJson(stdout);
  if (isRecord(parsed)) {
    const command = isRecord(parsed.command) ? parsed.command : undefined;
    const data = command && isRecord(command.data) ? command.data : undefined;
    const rawGroups = data && Array.isArray(data.groups) ? data.groups : undefined;

    if (rawGroups) {
      const groups: AdapterQuotaGroup[] = [];
      for (let gi = 0; gi < rawGroups.length; gi += 1) {
        const rawGroup = rawGroups[gi];
        if (!isRecord(rawGroup)) continue;
        const groupName = optString(rawGroup.name) ?? `配额组 ${gi + 1}`;
        const rawBuckets = Array.isArray(rawGroup.buckets) ? rawGroup.buckets : [];
        const buckets: AdapterQuotaBucket[] = [];
        for (let bi = 0; bi < rawBuckets.length; bi += 1) {
          const rawBucket = rawBuckets[bi];
          if (!isRecord(rawBucket)) continue;
          const fraction = rawBucket.remaining_fraction;
          if (typeof fraction !== 'number' || !Number.isFinite(fraction)) continue;
          const remainingPercent = clampPercent(fraction * 100);
          const windowCode = optString(rawBucket.window);
          const label = formatAntigravityBucketLabel(windowCode, optString(rawBucket.name));
          const resetAt = normalizeIsoTimestamp(rawBucket.reset_time);
          const description = optString(rawBucket.description);
          buckets.push({
            id: optString(rawBucket.id) ?? `${groupName}-${windowCode ?? bi}`,
            label,
            ...(windowCode ? { window: windowCode } : {}),
            remainingPercent,
            usedPercent: 100 - remainingPercent,
            ...(resetAt ? { resetAt } : {}),
            ...(description ? { description } : {}),
          });
        }
        if (buckets.length > 0) {
          const groupDesc = optString(rawGroup.description);
          groups.push({
            id: `group-${gi}`,
            name: groupName,
            ...(groupDesc ? { description: groupDesc } : {}),
            buckets,
          });
        }
      }

      if (groups.length > 0) {
        const limited = groups.some((g) => g.buckets.some((b) => b.remainingPercent <= 0));
        return {
          adapterId: 'antigravity',
          support: 'full',
          status: limited ? 'limited' : 'ok',
          ...(plan ? { plan } : {}),
          source,
          groups,
          fetchedAt,
          ...durationMeta,
        };
      }
    }

    const errText =
      optString(parsed.error) ??
      optString(parsed.message) ??
      optString(parsed.response) ??
      optString(options.stderr);
    if (errText && looksUnauthenticated(errText)) {
      return {
        adapterId: 'antigravity',
        support: 'full',
        status: 'unauthenticated',
        ...(plan ? { plan } : {}),
        source,
        note: 'Antigravity CLI 尚未登录，请先运行 agy login。',
        groups: [],
        fetchedAt,
        ...durationMeta,
      };
    }
    return {
      adapterId: 'antigravity',
      support: 'full',
      status: 'error',
      ...(plan ? { plan } : {}),
      source,
      note: sanitizeCliMessage(errText, 'agy usage 未返回可用额度数据。'),
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  const combined = `${stdout}\n${options.stderr ?? ''}`;
  if (looksUnauthenticated(combined)) {
    return {
      adapterId: 'antigravity',
      support: 'full',
      status: 'unauthenticated',
      ...(plan ? { plan } : {}),
      source,
      note: 'Antigravity CLI 尚未登录，请先运行 agy login。',
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  const exitHint =
    typeof options.exitCode === 'number' && options.exitCode !== 0
      ? `agy usage 返回退出码 ${options.exitCode}`
      : '未能解析 agy usage 输出';
  return {
    adapterId: 'antigravity',
    support: 'full',
    status: 'error',
    ...(plan ? { plan } : {}),
    source,
    note: sanitizeCliMessage(options.stderr || stdout, exitHint),
    groups: [],
    fetchedAt,
    ...durationMeta,
  };
}

function parseCodexWindowBucket(
  idPrefix: string,
  kind: 'primary' | 'secondary',
  rawWindow: unknown,
): AdapterQuotaBucket | undefined {
  if (!isRecord(rawWindow)) return undefined;
  if (typeof rawWindow.usedPercent !== 'number' || !Number.isFinite(rawWindow.usedPercent)) {
    return undefined;
  }
  const usedPercent = clampPercent(rawWindow.usedPercent);
  const remainingPercent = 100 - usedPercent;
  const meta = formatCodexWindowMeta(rawWindow.windowDurationMins, kind);
  const resetAt = normalizeIsoTimestamp(rawWindow.resetsAt);
  return {
    id: `${idPrefix}-${kind}`,
    label: meta.label,
    window: meta.window,
    remainingPercent,
    usedPercent,
    ...(resetAt ? { resetAt } : {}),
  };
}

function parseCodexCredits(rawCredits: unknown): AdapterQuotaCredits | undefined {
  if (!isRecord(rawCredits)) return undefined;
  const hasCredits = Boolean(rawCredits.hasCredits);
  const unlimited = Boolean(rawCredits.unlimited);
  let balance: string | undefined;
  if (typeof rawCredits.balance === 'string' && rawCredits.balance.trim()) {
    balance = rawCredits.balance.trim();
  } else if (typeof rawCredits.balance === 'number' && Number.isFinite(rawCredits.balance)) {
    balance = String(rawCredits.balance);
  }
  return {
    hasCredits,
    unlimited,
    ...(balance !== undefined ? { balance } : {}),
  };
}

/**
 * Parses `codex app-server` `account/read` and `account/rateLimits/read` JSON-RPC results.
 * Strips all account PII (email, userId, accountId, workspaceRouting).
 */
export function parseCodexRateLimitsResult(
  accountResult: unknown,
  rateLimitsResult: unknown,
  options: { fetchedAt?: string; durationMs?: number } = {},
): AdapterQuotaSnapshot {
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  const source = 'codex app-server';
  const durationMeta =
    typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
      ? { durationMs: options.durationMs }
      : {};

  const acctObj = isRecord(accountResult) ? accountResult : undefined;
  const account = acctObj && isRecord(acctObj.account) ? acctObj.account : null;
  const requiresOpenaiAuth = acctObj?.requiresOpenaiAuth === true;
  const rlObj = isRecord(rateLimitsResult) ? rateLimitsResult : undefined;

  if (!account && (requiresOpenaiAuth || !rlObj)) {
    return {
      adapterId: 'codex',
      support: 'full',
      status: 'unauthenticated',
      source,
      note: 'Codex CLI 尚未登录，请先运行 codex login。',
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  const rawEntries: Array<{ key: string; entry: Record<string, unknown> }> = [];
  if (rlObj && isRecord(rlObj.rateLimitsByLimitId)) {
    for (const [key, value] of Object.entries(rlObj.rateLimitsByLimitId)) {
      if (isRecord(value)) rawEntries.push({ key, entry: value });
    }
  }
  if (rawEntries.length === 0 && rlObj && isRecord(rlObj.rateLimits)) {
    const key = optString(rlObj.rateLimits.limitId) ?? 'codex';
    rawEntries.push({ key, entry: rlObj.rateLimits });
  }

  const groups: AdapterQuotaGroup[] = [];
  let credits: AdapterQuotaCredits | undefined;
  let reached = rlObj?.ordinaryUsageAllowed === false;
  let planFromLimits: unknown;

  for (const { key, entry } of rawEntries) {
    if (planFromLimits === undefined && entry.planType !== undefined) {
      planFromLimits = entry.planType;
    }
    if (!credits) {
      credits = parseCodexCredits(entry.credits);
    }
    if (entry.rateLimitReachedType || entry.spendControlReached === true) {
      reached = true;
    }
    const id = optString(entry.limitId) ?? key;
    const rawName = optString(entry.limitName);
    const name = rawName ?? (id.toLowerCase() === 'codex' ? 'Codex' : id);
    const buckets: AdapterQuotaBucket[] = [];
    const primary = parseCodexWindowBucket(id, 'primary', entry.primary);
    if (primary) buckets.push(primary);
    const secondary = parseCodexWindowBucket(id, 'secondary', entry.secondary);
    if (secondary) buckets.push(secondary);
    if (buckets.length > 0) {
      groups.push({ id, name, buckets });
    }
  }

  const plan = formatCodexPlan(account?.planType ?? planFromLimits, account?.type);
  const anyZero = groups.some((g) => g.buckets.some((b) => b.remainingPercent <= 0));
  const status =
    groups.length === 0
      ? 'account_only'
      : reached || anyZero
        ? 'limited'
        : 'ok';
  const note =
    groups.length === 0
      ? '当前账号模式未返回周期限额窗口（如 API Key 按量计费）。'
      : undefined;

  return {
    adapterId: 'codex',
    support: 'full',
    status,
    ...(plan ? { plan } : {}),
    source,
    ...(note ? { note } : {}),
    groups,
    ...(credits ? { credits } : {}),
    fetchedAt,
    ...durationMeta,
  };
}

/** Parses `qoderclicn status -o json` output without retaining username, email, or org_id. */
export function parseQoderStatusJson(
  stdout: string,
  options: { fetchedAt?: string; durationMs?: number; stderr?: string } = {},
): AdapterQuotaSnapshot {
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  const source = 'qoderclicn status -o json';
  const durationMeta =
    typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
      ? { durationMs: options.durationMs }
      : {};

  const parsed = parseLooseJson(stdout);
  if (!isRecord(parsed)) {
    return {
      adapterId: 'qoder',
      support: 'account-only',
      status: 'error',
      source,
      note: sanitizeCliMessage(options.stderr || stdout, '未能解析 Qoder CLI 状态输出。'),
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  if (parsed.logged_in !== true) {
    return {
      adapterId: 'qoder',
      support: 'account-only',
      status: 'unauthenticated',
      source,
      note: 'Qoder CLI 尚未登录，请先运行 qoderclicn login。',
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  const plan = formatQoderPlan(parsed.user_type, parsed.account_type);
  return {
    adapterId: 'qoder',
    support: 'account-only',
    status: 'account_only',
    ...(plan ? { plan } : {}),
    source,
    note: '官方 CLI 暂未提供独立只读额度接口，可在 Qoder 会话中输入 /usage 查看积分。',
    groups: [],
    fetchedAt,
    ...durationMeta,
  };
}

/** Parses `claude auth status --json` output without retaining email or account identifiers. */
export function parseClaudeAuthStatusJson(
  stdout: string,
  options: { fetchedAt?: string; durationMs?: number; stderr?: string } = {},
): AdapterQuotaSnapshot {
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  const source = 'claude auth status --json';
  const durationMeta =
    typeof options.durationMs === 'number' && Number.isFinite(options.durationMs)
      ? { durationMs: options.durationMs }
      : {};

  const parsed = parseLooseJson(stdout);
  if (!isRecord(parsed)) {
    return {
      adapterId: 'claude',
      support: 'account-only',
      status: 'error',
      source,
      note: sanitizeCliMessage(options.stderr || stdout, '未能解析 Claude Code 认证状态输出。'),
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  if (parsed.loggedIn !== true) {
    return {
      adapterId: 'claude',
      support: 'account-only',
      status: 'unauthenticated',
      source,
      note: 'Claude Code 尚未登录（请先运行 claude auth login；官方 CLI 暂未提供独立只读额度命令）。',
      groups: [],
      fetchedAt,
      ...durationMeta,
    };
  }

  const plan = formatClaudePlan(parsed.subscriptionType, parsed.authMethod);
  return {
    adapterId: 'claude',
    support: 'account-only',
    status: 'account_only',
    ...(plan ? { plan } : {}),
    source,
    note: '官方 CLI 暂未提供独立只读额度命令，可在 Claude Code 中输入 /usage 查看。',
    groups: [],
    fetchedAt,
    ...durationMeta,
  };
}
