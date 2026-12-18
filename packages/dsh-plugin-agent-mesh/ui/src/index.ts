/**
 * Bundle entry: registers exactly one host module factory.
 *
 * This is the only file that touches the DSH loader global. The factory receives `require`,
 * hands React to the runtime module, and only then builds the panel exports.
 */
import { createModule } from './module.js';
import { loadHostPrimitives, setReact } from './runtime.js';
import type { AgentMeshModuleLoader, ReactModule } from './ui-types.js';

declare global {
  interface Window {
    /** Installed by DSH before it loads a plugin panel. */
    __ModuleLoader__?: AgentMeshModuleLoader;
  }
}

const loader = window.__ModuleLoader__;
if (!loader) {
  throw new Error('[agent-mesh] window.__ModuleLoader__ is missing; the panel must be loaded by DSH');
}

loader.load({
  id: '@agent-mesh/dsh-plugin-agent-mesh',
  factory: (require: (id: string) => unknown) => {
    setReact(require('react') as ReactModule);
    loadHostPrimitives(require);
    return createModule();
  },
});
