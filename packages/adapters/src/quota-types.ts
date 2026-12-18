import type { AcpDiagnosticListener } from '@agent-mesh/acp-core';
import type { AdapterDiscoveryContext } from './types.js';

/** How much subscription quota data an adapter can obtain via official read-only CLI mechanisms. */
export type AdapterQuotaSupport = 'full' | 'account-only' | 'unsupported';

/** Normalized availability/health state of a subscription quota snapshot. */
export type AdapterQuotaStatus =
  | 'ok'
  | 'limited'
  | 'account_only'
  | 'unauthenticated'
  | 'unsupported'
  | 'unavailable'
  | 'error';

/** Single rate-limit or usage window inside a quota group. */
export interface AdapterQuotaBucket {
  id: string;
  label: string;
  window?: string;
  remainingPercent: number;
  usedPercent: number;
  resetAt?: string;
  description?: string;
}

/** Logical group of quota buckets (e.g. "Gemini Models", "Claude and GPT models", "Codex"). */
export interface AdapterQuotaGroup {
  id: string;
  name: string;
  description?: string;
  buckets: AdapterQuotaBucket[];
}

/** Optional credit balance reported alongside rolling quota windows. */
export interface AdapterQuotaCredits {
  hasCredits: boolean;
  unlimited: boolean;
  balance?: string;
}

/** Normalized, PII-free subscription quota snapshot cached per adapter. */
export interface AdapterQuotaSnapshot {
  adapterId: string;
  support: AdapterQuotaSupport;
  status: AdapterQuotaStatus;
  plan?: string;
  source?: string;
  note?: string;
  groups: AdapterQuotaGroup[];
  credits?: AdapterQuotaCredits;
  fetchedAt: string;
  durationMs?: number;
}

export interface AdapterQuotaFetchOptions {
  cwd?: string;
  timeoutMs?: number;
  commandOverride?: string;
  cachedPlan?: string;
  contextOverrides?: Partial<AdapterDiscoveryContext>;
  fetchImpl?: typeof fetch;
  onDiagnostic?: AcpDiagnosticListener;
}

export type AdapterQuotaFetcher = (
  adapterId: string,
  options?: AdapterQuotaFetchOptions,
) => Promise<AdapterQuotaSnapshot>;
