import type { AcpSessionManager } from '@agent-mesh/acp-core';
import { isContextWindowConfigId, isValidContextLimit, supportsContextLimit } from './context-limit.js';

export type PreferenceControls = Pick<AcpSessionManager, 'setMode' | 'setModel' | 'setConfigOption'>;

export async function applySessionPreferences(
  manager: Pick<AcpSessionManager, 'get'>,
  controls: PreferenceControls,
  sessionId: string,
  prefs: {
    modeId?: string;
    modelId?: string;
    reasoningEffort?: string;
    configOptions?: Record<string, string>;
    contextLimit?: number;
  },
): Promise<void> {
  const current = manager.get(sessionId, { includeEvents: false });
  if (!current) return;

  if (
    prefs.modeId &&
    current.modes?.availableModes?.length &&
    current.modes.currentModeId !== prefs.modeId
  ) {
    await controls.setMode(sessionId, prefs.modeId);
  }
  if (prefs.modelId) {
    const modelOpt = current.configOptions?.find(
      (opt) => opt.category === 'model' || opt.id === 'model',
    );
    if (modelOpt || current.models) {
      const currentModel = modelOpt?.currentValue ?? current.models?.currentModelId;
      if (currentModel !== prefs.modelId) {
        await controls.setModel(sessionId, prefs.modelId);
      }
    }
  }
  if (prefs.reasoningEffort) {
    const latest = manager.get(sessionId, { includeEvents: false }) ?? current;
    const effortOpt = latest.configOptions?.find(
      (opt) => opt.category === 'thought_level' || /reason|thought|effort/i.test(opt.id),
    );
    if (effortOpt && effortOpt.currentValue !== prefs.reasoningEffort) {
      await controls.setConfigOption(sessionId, effortOpt.id, prefs.reasoningEffort);
    }
  }
  const contextLimit = prefs.contextLimit;
  const adapterId = current.adapterId;
  // Unified Agent Profile default. MiniMax exposes its native option over ACP; Qoder,
  // Claude Code and Codex receive the same saved value through their launch spec instead.
  if (
    contextLimit !== undefined &&
    adapterId === 'minimax' &&
    isValidContextLimit(adapterId, contextLimit)
  ) {
    const latest = manager.get(sessionId, { includeEvents: false }) ?? current;
    const value = String(contextLimit);
    const option = latest.configOptions?.find(
      (opt) => isContextWindowConfigId(opt.id) && opt.type === 'select',
    );
    if (
      option &&
      option.type === 'select' &&
      option.currentValue !== value &&
      offersValue(option.options, value)
    ) {
      await controls.setConfigOption(sessionId, option.id, value);
    }
  }
  // Last: options such as a context window are scoped to the model chosen above.
  for (const [configId, value] of Object.entries(prefs.configOptions ?? {})) {
    if (
      contextLimit !== undefined &&
      supportsContextLimit(adapterId) &&
      isValidContextLimit(adapterId, contextLimit) &&
      isContextWindowConfigId(configId)
    ) {
      continue;
    }
    const latest = manager.get(sessionId, { includeEvents: false }) ?? current;
    const option = latest.configOptions?.find((opt) => opt.id === configId);
    // A saved default the agent no longer offers is skipped, never sent as an unknown value.
    if (!option || option.type !== 'select' || option.currentValue === value || !offersValue(option.options, value)) continue;
    await controls.setConfigOption(sessionId, configId, value);
  }
}

/** Select options may be flat or grouped (`{ group, options }`). */
export function offersValue(entries: readonly unknown[] | null | undefined, value: string): boolean {
  return (entries ?? []).some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const rec = entry as { value?: unknown; options?: readonly unknown[] };
    return rec.value === value || (Array.isArray(rec.options) && offersValue(rec.options, value));
  });
}
