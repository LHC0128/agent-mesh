import * as fs from 'node:fs/promises';
import path from 'node:path';
import { parseMinimaxCodingPlanRemainsJson } from './quota-parsers.js';
import type { AdapterQuotaSnapshot } from './quota-types.js';

const MINIMAX_CN_ORIGIN = 'https://www.minimaxi.com';
const MINIMAX_GLOBAL_ORIGIN = 'https://platform.minimax.io';
const MINIMAX_REMAINS_PATH = '/v1/api/openplatform/coding_plan/remains';
const MINIMAX_SOURCE = 'minimax coding_plan/remains';

interface MinimaxAuthRecord {
  accessToken: string;
  region: string;
  baseUrl: string;
  expiresAtMs?: number;
}

type MinimaxAuthLookup =
  | { state: 'authenticated'; record: MinimaxAuthRecord }
  | { state: 'expired' }
  | { state: 'unauthenticated' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveMinimaxOrigin(region: string): string {
  return region.trim().toLowerCase() === 'cn' ? MINIMAX_CN_ORIGIN : MINIMAX_GLOBAL_ORIGIN;
}

async function readJsonFile(filePath: string): Promise<unknown> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Reads MiniMax Code's local managed-login session from `~/.minimax/auth/prod/<region>/mcode-public/`.
 * Keeps the access token strictly in memory and never returns it in any snapshot or error.
 */
async function readMinimaxManagedAuth(homeDir: string, nowMs = Date.now()): Promise<MinimaxAuthLookup> {
  const prodDir = path.join(homeDir, '.minimax', 'auth', 'prod');
  let regionDirs: string[];
  try {
    const entries = await fs.readdir(prodDir, { withFileTypes: true });
    regionDirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return { state: 'unauthenticated' };
  }

  let bestValid: MinimaxAuthRecord | undefined;
  let sawExpired = false;

  for (const regionDir of regionDirs) {
    const baseDir = path.join(prodDir, regionDir, 'mcode-public');
    const stateObj = await readJsonFile(path.join(baseDir, 'auth-state.json'));
    const authObj = await readJsonFile(path.join(baseDir, 'auth.json'));

    const stateRec = isRecord(stateObj) ? stateObj : undefined;
    if (stateRec && typeof stateRec.status === 'string' && stateRec.status !== 'authenticated') {
      continue;
    }

    const region =
      stateRec && typeof stateRec.region === 'string' && stateRec.region.trim()
        ? stateRec.region.trim()
        : regionDir;

    const records = isRecord(authObj) && isRecord(authObj.records) ? Object.values(authObj.records) : [];
    for (const rawRec of records) {
      if (!isRecord(rawRec)) continue;
      const accessToken = typeof rawRec.accessToken === 'string' ? rawRec.accessToken.trim() : '';
      if (!accessToken) continue;

      const expiresAtMs =
        typeof rawRec.expiresAtMs === 'number' && Number.isFinite(rawRec.expiresAtMs)
          ? rawRec.expiresAtMs
          : typeof stateRec?.expiresAtMs === 'number' && Number.isFinite(stateRec.expiresAtMs)
            ? stateRec.expiresAtMs
            : undefined;

      if (expiresAtMs !== undefined && expiresAtMs <= nowMs) {
        sawExpired = true;
        continue;
      }

      const candidate: MinimaxAuthRecord = {
        accessToken,
        region,
        baseUrl: resolveMinimaxOrigin(region),
        ...(expiresAtMs !== undefined ? { expiresAtMs } : {}),
      };

      if (!bestValid || (candidate.expiresAtMs ?? 0) > (bestValid.expiresAtMs ?? 0)) {
        bestValid = candidate;
      }
    }
  }

  if (bestValid) return { state: 'authenticated', record: bestValid };
  if (sawExpired) return { state: 'expired' };
  return { state: 'unauthenticated' };
}

export async function fetchMinimaxQuota(options: {
  homeDir: string;
  timeoutMs: number;
  cachedPlan?: string;
  fetchedAt: string;
  startedAt: number;
  fetchImpl?: typeof fetch;
}): Promise<AdapterQuotaSnapshot> {
  const auth = await readMinimaxManagedAuth(options.homeDir);
  if (auth.state === 'unauthenticated') {
    return {
      adapterId: 'minimax',
      support: 'full',
      status: 'unauthenticated',
      ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
      source: MINIMAX_SOURCE,
      note: 'MiniMax Code 尚未登录，请先运行 mcode login。',
      groups: [],
      fetchedAt: options.fetchedAt,
      durationMs: Date.now() - options.startedAt,
    };
  }
  if (auth.state === 'expired') {
    return {
      adapterId: 'minimax',
      support: 'full',
      status: 'unauthenticated',
      ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
      source: MINIMAX_SOURCE,
      note: 'MiniMax Code 登录已过期，请先运行 mcode login。',
      groups: [],
      fetchedAt: options.fetchedAt,
      durationMs: Date.now() - options.startedAt,
    };
  }

  const url = new URL(MINIMAX_REMAINS_PATH, auth.record.baseUrl);
  url.searchParams.set('business', 'Agent');
  url.searchParams.set('device_platform', 'mcode');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  timer.unref();

  try {
    const fetchFn = options.fetchImpl ?? fetch;
    const response = await fetchFn(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${auth.record.accessToken}`,
      },
      signal: controller.signal,
    });
    const durationMs = Date.now() - options.startedAt;

    if (response.status === 401 || response.status === 403) {
      return {
        adapterId: 'minimax',
        support: 'full',
        status: 'unauthenticated',
        ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
        source: MINIMAX_SOURCE,
        note: 'MiniMax Code 登录已过期，请先运行 mcode login。',
        groups: [],
        fetchedAt: options.fetchedAt,
        durationMs,
      };
    }

    if (!response.ok) {
      return {
        adapterId: 'minimax',
        support: 'full',
        status: 'error',
        ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
        source: MINIMAX_SOURCE,
        note: `MiniMax 额度接口返回 HTTP ${response.status}。`,
        groups: [],
        fetchedAt: options.fetchedAt,
        durationMs,
      };
    }

    let body: unknown;
    try {
      body = (await response.json()) as unknown;
    } catch {
      return {
        adapterId: 'minimax',
        support: 'full',
        status: 'error',
        ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
        source: MINIMAX_SOURCE,
        note: '未能解析 MiniMax 额度接口响应。',
        groups: [],
        fetchedAt: options.fetchedAt,
        durationMs,
      };
    }

    return parseMinimaxCodingPlanRemainsJson(body, {
      plan: options.cachedPlan,
      fetchedAt: options.fetchedAt,
      durationMs,
    });
  } catch (error) {
    const durationMs = Date.now() - options.startedAt;
    const aborted =
      controller.signal.aborted ||
      (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
    return {
      adapterId: 'minimax',
      support: 'full',
      status: 'error',
      ...(options.cachedPlan ? { plan: options.cachedPlan } : {}),
      source: MINIMAX_SOURCE,
      note: aborted
        ? 'MiniMax 额度查询超时。'
        : `MiniMax 额度查询失败：${error instanceof Error ? error.message : String(error)}`,
      groups: [],
      fetchedAt: options.fetchedAt,
      durationMs,
    };
  } finally {
    clearTimeout(timer);
  }
}
