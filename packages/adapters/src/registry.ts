import { findLaunchSpecViolation, type AcpLaunchSpec } from '@agent-mesh/acp-core';
import { BUILTIN_ADAPTERS } from './agents/index.js';
import { createDiscoveryContext } from './helpers.js';
import type { AdapterDefinition, AdapterDiscoveryContext } from './types.js';

const ADAPTER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/i;

const registry = new Map<string, AdapterDefinition>(
  BUILTIN_ADAPTERS.map((definition) => [definition.id, definition]),
);

const changeListeners = new Set<() => void>();

function notifyRegistryChange(): void {
  for (const listener of changeListeners) {
    listener();
  }
}

export function onAdapterRegistryChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function listAdapterDefinitions(): AdapterDefinition[] {
  return [...registry.values()];
}

export function getAdapterDefinition(id: string): AdapterDefinition | undefined {
  return registry.get(id);
}

/**
 * Registers or replaces an ACP adapter definition at runtime.
 * Returns a disposer that restores the previous definition (or removes it).
 */
export function registerAdapterDefinition(definition: AdapterDefinition): () => void {
  const id = typeof definition.id === 'string' ? definition.id.trim() : '';
  if (!id || !ADAPTER_ID_PATTERN.test(id)) {
    throw new Error(`Invalid adapter id '${definition.id}': expected /^[a-z0-9][a-z0-9._-]*$/i.`);
  }
  if (!definition.title?.trim()) {
    throw new Error(`Adapter '${id}' must provide a non-empty title.`);
  }
  const previous = registry.get(id);
  registry.set(id, definition);
  notifyRegistryChange();

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (registry.get(id) !== definition) return;
    if (previous) {
      registry.set(id, previous);
    } else {
      registry.delete(id);
    }
    notifyRegistryChange();
  };
}

export function unregisterAdapterDefinition(id: string): boolean {
  const deleted = registry.delete(id);
  if (deleted) {
    notifyRegistryChange();
  }
  return deleted;
}

/**
 * Builds a validated `AcpLaunchSpec` for a registered adapter given a concrete executable path.
 * Used both by automatic discovery and when the user overrides `command` in config.json.
 */
export function buildAdapterLaunchSpec(
  id: string,
  command: string,
  contextOverrides?: Partial<AdapterDiscoveryContext>,
): AcpLaunchSpec | undefined {
  const definition = registry.get(id);
  if (!definition) return undefined;
  const spec = definition.buildLaunchSpec(command, createDiscoveryContext(contextOverrides));
  const violation = findLaunchSpecViolation(spec);
  if (violation) {
    throw new Error(`Adapter '${id}' produced an invalid launch spec: ${violation}.`);
  }
  return spec;
}
