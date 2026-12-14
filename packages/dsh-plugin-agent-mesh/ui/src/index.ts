/**
 * Bundle entry: registers exactly one host module factory.
 *
 * This is the only file that touches the DSH loader global. The factory receives `require`,
 * hands React to the runtime module, and only then builds the panel exports.
 */
import { createModule } from './module.js';
import { setHostMarkdownText, setReact } from './runtime.js';
import type { AgentMeshModuleLoader, ReactModule } from './ui-types.js';

interface LoaderWindow {
  __ModuleLoader__?: AgentMeshModuleLoader;
}

function resolveHostMarkdownText(require: (id: string) => unknown): unknown {
  for (const spec of [
    '@deepseek-ai/dsh-client-ui-primitives/client',
    '@deepseek-ai/dsh-client-ui-primitives',
  ]) {
    try {
      const mod = require(spec) as { MarkdownText?: unknown } | null | undefined;
      if (mod?.MarkdownText) return mod.MarkdownText;
    } catch (error) {
      console.debug?.(`[agent-mesh] optional host module '${spec}' unavailable:`, error);
    }
  }
  return null;
}

const loader = (window as unknown as LoaderWindow).__ModuleLoader__;
if (!loader) {
  throw new Error('[agent-mesh] window.__ModuleLoader__ is missing; the panel must be loaded by DSH');
}

loader.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require: (id: string) => unknown) => {
    setReact(require('react') as ReactModule);
    setHostMarkdownText(resolveHostMarkdownText(require));
    return createModule();
  },
});
