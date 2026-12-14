import type { AcpSessionManager } from '@agent-mesh/acp-core';

export type PreferenceControls = Pick<AcpSessionManager, 'setMode' | 'setModel' | 'setConfigOption'>;

export async function applySessionPreferences(
  manager: Pick<AcpSessionManager, 'get'>,
  controls: PreferenceControls,
  sessionId: string,
  prefs: { modeId?: string; modelId?: string; reasoningEffort?: string },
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
}
