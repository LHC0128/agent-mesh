/**
 * DSH host contract for client-side plugin bundles.
 *
 * The host evaluates a single file that registers exactly one module factory:
 *   window.__ModuleLoader__.load({ id, factory: (require) => exports })
 * Keep this file free of imports/exports so TypeScript treats it as global script scope.
 */
interface AgentMeshModuleLoader {
  load(mod: {
    id: string;
    factory: (require: (id: string) => unknown) => unknown;
  }): void;
}

interface Window {
  __ModuleLoader__?: AgentMeshModuleLoader;
}
